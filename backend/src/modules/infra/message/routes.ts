import { createHmac } from 'node:crypto';
import { count, desc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  notDeletedWhere,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { sealSecret, unsealSecret } from '@/framework/security/totp';
import { infraMsgChannel, infraMsgLog, infraMsgTemplate } from './schema';

const channelTypeSchema = z.enum(['email', 'sms', 'webhook']);
const channelProviderSchema = z.enum(['mock', 'webhook', 'smtp', 'aliyun_sms', 'tencent_sms']);
const codeSlugSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_.-]{2,64}$/, '编码仅允许字母、数字、下划线、点或连字符');

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), '仅支持 http/https 协议地址');

const webhookConfigSchema = z.object({
  url: httpUrlSchema,
  secret: z.string().optional(),
  headers: z.record(z.string()).optional(),
});

const smtpConfigSchema = z.object({
  host: z.string().min(1),
  port: z.coerce.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  user: z.string().optional(),
  pass: z.string().optional(),
  from: z.string().min(1),
});

const smsConfigSchema = z.object({
  endpoint: httpUrlSchema.optional(),
  accessKeyId: z.string().optional(),
  accessKeySecret: z.string().optional(),
  secretId: z.string().optional(),
  secretKey: z.string().optional(),
  signName: z.string().optional(),
  templateId: z.string().optional(),
});

const channelItemSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  channelType: z.string(),
  provider: z.string(),
  hasConfig: z.boolean(),
  configJson: z.string(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

const templateItemSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  channelCode: z.string(),
  subject: z.string(),
  content: z.string(),
  params: z.array(z.string()),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

const logItemSchema = z.object({
  id: z.number(),
  channelCode: z.string(),
  channelType: z.string(),
  templateCode: z.string(),
  recipient: z.string(),
  subject: z.string(),
  content: z.string(),
  params: z.record(z.string()),
  status: z.number(),
  errorMsg: z.string(),
  sendTime: z.string(),
  createTime: z.string(),
});

export function extractTemplateParams(subject: string, content: string): string[] {
  const seen = new Set<string>();
  const combined = `${subject}\n${content}`;
  for (const match of combined.matchAll(/\$\{([a-zA-Z0-9_]+)\}/g)) {
    seen.add(match[1]);
  }
  return [...seen];
}

export function renderMessageTemplate(text: string, params: Record<string, string>): string {
  return text.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => params[key] ?? '');
}

function validateConfigJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new BizError(400, '通道配置必须是合法的 JSON 对象');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BizError(400, '通道配置必须是 JSON 对象');
  }
  return JSON.stringify(parsed);
}

async function dispatchMessage(input: {
  provider: z.infer<typeof channelProviderSchema>;
  channelCode: string;
  templateCode: string;
  configJson: string;
  recipient: string;
  subject: string;
  content: string;
  params: Record<string, string>;
}): Promise<{ ok: boolean; errorMsg: string }> {
  let rawConfig: Record<string, unknown> = {};
  if (input.configJson) {
    try {
      rawConfig = JSON.parse(unsealSecret(input.configJson)) as Record<string, unknown>;
    } catch {
      return { ok: false, errorMsg: '通道加密配置解密失败' };
    }
  }

  switch (input.provider) {
    case 'mock':
      return { ok: true, errorMsg: '' };

    case 'webhook': {
      const parsed = webhookConfigSchema.safeParse(rawConfig);
      if (!parsed.success) {
        return { ok: false, errorMsg: `Webhook 通道配置无效: ${parsed.error.issues[0]?.message ?? 'missing url'}` };
      }
      const bodyStr = JSON.stringify({
        channelCode: input.channelCode,
        templateCode: input.templateCode,
        recipient: input.recipient,
        subject: input.subject,
        content: input.content,
        params: input.params,
        timestamp: new Date().toISOString(),
      });
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(parsed.data.headers ?? {}),
      };
      if (parsed.data.secret) {
        const sig = createHmac('sha256', parsed.data.secret).update(bodyStr).digest('hex');
        headers['X-RuoYi-Signature'] = `sha256=${sig}`;
      }
      try {
        const res = await fetch(parsed.data.url, {
          method: 'POST',
          headers,
          body: bodyStr,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) {
          const errText = (await res.text().catch(() => '')).slice(0, 300);
          return { ok: false, errorMsg: `Webhook HTTP ${res.status}${errText ? `: ${errText}` : ''}` };
        }
        return { ok: true, errorMsg: '' };
      } catch (err) {
        return {
          ok: false,
          errorMsg: `Webhook 请求异常: ${err instanceof Error ? err.message : String(err)}`.slice(0, 1000),
        };
      }
    }

    case 'smtp': {
      const parsed = smtpConfigSchema.safeParse(rawConfig);
      if (!parsed.success) {
        return { ok: false, errorMsg: `SMTP 配置无效: ${parsed.error.issues[0]?.message ?? 'invalid config'}` };
      }
      const cfg = parsed.data;
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
      try {
        await transporter.sendMail({
          from: cfg.from,
          to: input.recipient,
          subject: input.subject || input.templateCode,
          text: input.content,
        });
        return { ok: true, errorMsg: '' };
      } catch (err) {
        return {
          ok: false,
          errorMsg: `SMTP 发送失败: ${err instanceof Error ? err.message : String(err)}`.slice(0, 1000),
        };
      } finally {
        transporter.close();
      }
    }

    case 'aliyun_sms':
    case 'tencent_sms': {
      const parsed = smsConfigSchema.safeParse(rawConfig);
      if (!parsed.success || !parsed.data.endpoint) {
        return {
          ok: false,
          errorMsg: `短信渠道 ${input.provider} 未配置 HTTP 网关 endpoint，请配置企业短信网关 endpoint 或改用 webhook/mock 通道`,
        };
      }
      try {
        const res = await fetch(parsed.data.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: input.provider,
            signName: parsed.data.signName ?? '',
            templateId: parsed.data.templateId ?? input.templateCode,
            recipient: input.recipient,
            content: input.content,
            params: input.params,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) {
          return { ok: false, errorMsg: `短信网关返回 HTTP ${res.status}` };
        }
        return { ok: true, errorMsg: '' };
      } catch (err) {
        return {
          ok: false,
          errorMsg: `短信网关请求失败: ${err instanceof Error ? err.message : String(err)}`.slice(0, 1000),
        };
      }
    }

    default: {
      const _exhaustive: never = input.provider;
      return { ok: false, errorMsg: `不支持的消息服务商: ${String(_exhaustive)}` };
    }
  }
}

export const messageRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/channel/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:query')],
      schema: {
        tags: ['消息通道'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          code: z.string().optional(),
          name: z.string().optional(),
          channelType: channelTypeSchema.optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(channelItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, code, name, channelType, status } = request.query;
      const whereClause = notDeletedWhere(
        infraMsgChannel,
        code ? ilike(infraMsgChannel.code, `%${escapeLike(code)}%`) : undefined,
        name ? ilike(infraMsgChannel.name, `%${escapeLike(name)}%`) : undefined,
        channelType ? eq(infraMsgChannel.channelType, channelType) : undefined,
        status !== undefined ? eq(infraMsgChannel.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraMsgChannel).where(whereClause);
      const rows = await db
        .select()
        .from(infraMsgChannel)
        .where(whereClause)
        .orderBy(desc(infraMsgChannel.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          channelType: r.channelType,
          provider: r.provider,
          hasConfig: Boolean(r.configJson),
          configJson: r.configJson ? '******' : '',
          status: r.status,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/channel/simple-list',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:query')],
      schema: {
        tags: ['消息通道'],
        response: {
          200: okSchema(
            z.array(
              z.object({
                code: z.string(),
                name: z.string(),
                channelType: z.string(),
                provider: z.string(),
              })
            )
          ),
        },
      },
    },
    async () => {
      const rows = await db
        .select({
          code: infraMsgChannel.code,
          name: infraMsgChannel.name,
          channelType: infraMsgChannel.channelType,
          provider: infraMsgChannel.provider,
        })
        .from(infraMsgChannel)
        .where(notDeletedWhere(infraMsgChannel, eq(infraMsgChannel.status, 0)))
        .orderBy(desc(infraMsgChannel.id));
      return ok(rows);
    }
  );

  app.post(
    '/channel/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:create')],
      schema: {
        tags: ['消息通道'],
        body: z.object({
          code: codeSlugSchema,
          name: z.string().trim().min(1).max(64),
          channelType: channelTypeSchema,
          provider: channelProviderSchema,
          configJson: z.string().max(4000).default(''),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const { configJson, ...rest } = request.body;
      const normalizedConfig = validateConfigJsonText(configJson);
      const [created] = await db
        .insert(infraMsgChannel)
        .values({
          ...rest,
          configJson: normalizedConfig ? sealSecret(normalizedConfig) : '',
          ...auditCreateFields(),
        })
        .returning({ id: infraMsgChannel.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/channel/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:update')],
      schema: {
        tags: ['消息通道'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(1).max(64),
          channelType: channelTypeSchema,
          provider: channelProviderSchema,
          configJson: z.string().max(4000).optional(),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, configJson, ...rest } = request.body;
      let nextSealedConfig: string | undefined;
      if (configJson !== undefined && configJson.trim().length > 0) {
        const normalized = validateConfigJsonText(configJson);
        nextSealedConfig = sealSecret(normalized);
      }
      const updated = await db
        .update(infraMsgChannel)
        .set({
          ...rest,
          ...(nextSealedConfig !== undefined ? { configJson: nextSealedConfig } : {}),
          ...auditUpdateFields(),
        })
        .where(notDeletedWhere(infraMsgChannel, eq(infraMsgChannel.id, id)))
        .returning({ id: infraMsgChannel.id });
      if (updated.length === 0) throw new BizError(404, '消息通道不存在', 404);
      return ok(true);
    }
  );

  app.delete(
    '/channel/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:delete')],
      schema: {
        tags: ['消息通道'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(infraMsgChannel)
        .set(softDeleteValues())
        .where(notDeletedWhere(infraMsgChannel, eq(infraMsgChannel.id, request.query.id)))
        .returning({ id: infraMsgChannel.id });
      if (deleted.length === 0) throw new BizError(404, '消息通道不存在', 404);
      return ok(true);
    }
  );

  app.get(
    '/template/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:query')],
      schema: {
        tags: ['消息通道'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          code: z.string().optional(),
          name: z.string().optional(),
          channelCode: z.string().optional(),
        }),
        response: { 200: pageSchema(templateItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, code, name, channelCode } = request.query;
      const whereClause = notDeletedWhere(
        infraMsgTemplate,
        code ? ilike(infraMsgTemplate.code, `%${escapeLike(code)}%`) : undefined,
        name ? ilike(infraMsgTemplate.name, `%${escapeLike(name)}%`) : undefined,
        channelCode ? eq(infraMsgTemplate.channelCode, channelCode) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraMsgTemplate).where(whereClause);
      const rows = await db
        .select()
        .from(infraMsgTemplate)
        .where(whereClause)
        .orderBy(desc(infraMsgTemplate.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          channelCode: r.channelCode,
          subject: r.subject,
          content: r.content,
          params: r.params ?? [],
          status: r.status,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.post(
    '/template/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:create')],
      schema: {
        tags: ['消息通道'],
        body: z.object({
          code: codeSlugSchema,
          name: z.string().trim().min(1).max(64),
          channelCode: codeSlugSchema,
          subject: z.string().max(255).default(''),
          content: z.string().min(1).max(5000),
          params: z.array(z.string().trim().min(1)).optional(),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const [channel] = await db
        .select({ id: infraMsgChannel.id })
        .from(infraMsgChannel)
        .where(notDeletedWhere(infraMsgChannel, eq(infraMsgChannel.code, request.body.channelCode)))
        .limit(1);
      if (!channel) throw new BizError(400, `绑定通道不存在: ${request.body.channelCode}`);

      const params =
        request.body.params && request.body.params.length > 0
          ? [...new Set(request.body.params)]
          : extractTemplateParams(request.body.subject, request.body.content);

      const [created] = await db
        .insert(infraMsgTemplate)
        .values({
          ...request.body,
          params,
          ...auditCreateFields(),
        })
        .returning({ id: infraMsgTemplate.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/template/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:update')],
      schema: {
        tags: ['消息通道'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(1).max(64),
          channelCode: codeSlugSchema,
          subject: z.string().max(255).default(''),
          content: z.string().min(1).max(5000),
          params: z.array(z.string().trim().min(1)).optional(),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...rest } = request.body;
      const [channel] = await db
        .select({ id: infraMsgChannel.id })
        .from(infraMsgChannel)
        .where(notDeletedWhere(infraMsgChannel, eq(infraMsgChannel.code, rest.channelCode)))
        .limit(1);
      if (!channel) throw new BizError(400, `绑定通道不存在: ${rest.channelCode}`);

      const params =
        rest.params && rest.params.length > 0
          ? [...new Set(rest.params)]
          : extractTemplateParams(rest.subject, rest.content);

      const updated = await db
        .update(infraMsgTemplate)
        .set({
          ...rest,
          params,
          ...auditUpdateFields(),
        })
        .where(notDeletedWhere(infraMsgTemplate, eq(infraMsgTemplate.id, id)))
        .returning({ id: infraMsgTemplate.id });
      if (updated.length === 0) throw new BizError(404, '消息模板不存在', 404);
      return ok(true);
    }
  );

  app.delete(
    '/template/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:message:delete')],
      schema: {
        tags: ['消息通道'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(infraMsgTemplate)
        .set(softDeleteValues())
        .where(notDeletedWhere(infraMsgTemplate, eq(infraMsgTemplate.id, request.query.id)))
        .returning({ id: infraMsgTemplate.id });
      if (deleted.length === 0) throw new BizError(404, '消息模板不存在', 404);
      return ok(true);
    }
  );

  app.post(
    '/send',
    {
      preHandler: [requirePermission('infra:message:send')],
      schema: {
        tags: ['消息通道'],
        body: z.object({
          templateCode: codeSlugSchema,
          recipient: z.string().trim().min(1).max(255),
          params: z.record(z.string()).default({}),
        }),
        response: {
          200: okSchema(
            z.object({
              logId: z.number(),
              status: z.number(),
              errorMsg: z.string(),
              subject: z.string(),
              content: z.string(),
            })
          ),
        },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { templateCode, recipient, params } = request.body;

      const [tpl] = await db
        .select()
        .from(infraMsgTemplate)
        .where(
          notDeletedWhere(
            infraMsgTemplate,
            eq(infraMsgTemplate.code, templateCode),
            eq(infraMsgTemplate.status, 0)
          )
        )
        .limit(1);
      if (!tpl) throw new BizError(404, `消息模板不存在或已停用: ${templateCode}`, 404);

      const [channel] = await db
        .select()
        .from(infraMsgChannel)
        .where(
          notDeletedWhere(
            infraMsgChannel,
            eq(infraMsgChannel.code, tpl.channelCode),
            eq(infraMsgChannel.status, 0)
          )
        )
        .limit(1);
      if (!channel) throw new BizError(404, `消息通道不存在或已停用: ${tpl.channelCode}`, 404);

      const requiredParams = tpl.params ?? [];
      const missingParams = requiredParams.filter((k) => params[k] === undefined);
      if (missingParams.length > 0) {
        throw new BizError(400, `缺少模板必填参数: ${missingParams.join(', ')}`);
      }

      const subject = renderMessageTemplate(tpl.subject, params).slice(0, 255);
      const content = renderMessageTemplate(tpl.content, params);
      const providerParsed = channelProviderSchema.safeParse(channel.provider);
      const result = providerParsed.success
        ? await dispatchMessage({
            provider: providerParsed.data,
            channelCode: channel.code,
            templateCode: tpl.code,
            configJson: channel.configJson,
            recipient,
            subject,
            content,
            params,
          })
        : { ok: false, errorMsg: `不支持的消息服务商: ${channel.provider}` };

      const status = result.ok ? 0 : 1;
      const [logRow] = await db
        .insert(infraMsgLog)
        .values({
          channelCode: channel.code,
          channelType: channel.channelType,
          templateCode: tpl.code,
          recipient,
          subject,
          content,
          params,
          status,
          errorMsg: result.errorMsg.slice(0, 1000),
          sendTime: new Date(),
          tenantId,
          ...auditCreateFields(),
        })
        .returning({ id: infraMsgLog.id });

      return ok({
        logId: logRow.id,
        status,
        errorMsg: result.errorMsg,
        subject,
        content,
      });
    }
  );

  app.get(
    '/log/page',
    {
      preHandler: [requirePermission('infra:message:query')],
      schema: {
        tags: ['消息通道'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          channelCode: z.string().optional(),
          templateCode: z.string().optional(),
          recipient: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(logItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, channelCode, templateCode, recipient, status } = request.query;
      const whereClause = tenantWhere(
        infraMsgLog,
        channelCode ? eq(infraMsgLog.channelCode, channelCode) : undefined,
        templateCode ? ilike(infraMsgLog.templateCode, `%${escapeLike(templateCode)}%`) : undefined,
        recipient ? ilike(infraMsgLog.recipient, `%${escapeLike(recipient)}%`) : undefined,
        status !== undefined ? eq(infraMsgLog.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraMsgLog).where(whereClause);
      const rows = await db
        .select()
        .from(infraMsgLog)
        .where(whereClause)
        .orderBy(desc(infraMsgLog.createTime), desc(infraMsgLog.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          channelCode: r.channelCode,
          channelType: r.channelType,
          templateCode: r.templateCode,
          recipient: r.recipient,
          subject: r.subject,
          content: r.content,
          params: r.params ?? {},
          status: r.status,
          errorMsg: r.errorMsg,
          sendTime: toIso(r.sendTime),
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );
};
