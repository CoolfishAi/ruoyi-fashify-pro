import { count, desc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  notDeletedWhere,
  softDeleteValues,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { infraConfig } from './schema';

const configItemSchema = z.object({
  id: z.number(),
  category: z.string(),
  name: z.string(),
  key: z.string(),
  value: z.string(),
  visible: z.boolean(),
  remark: z.string(),
  createTime: z.string(),
});

export const configRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:config:query')],
      schema: {
        tags: ['参数配置'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          key: z.string().optional(),
          category: z.string().optional(),
        }),
        response: { 200: pageSchema(configItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, key, category } = request.query;
      const whereClause = notDeletedWhere(
        infraConfig,
        name ? ilike(infraConfig.name, `%${escapeLike(name)}%`) : undefined,
        key ? ilike(infraConfig.key, `%${escapeLike(key)}%`) : undefined,
        category ? eq(infraConfig.category, category) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraConfig).where(whereClause);
      const rows = await db
        .select()
        .from(infraConfig)
        .where(whereClause)
        .orderBy(desc(infraConfig.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          category: r.category,
          name: r.name,
          key: r.key,
          value: r.visible ? r.value : '******',
          visible: r.visible,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/get-value-by-key',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['参数配置'],
        querystring: z.object({ key: z.string().min(1) }),
        response: { 200: okSchema(z.string().nullable()) },
      },
    },
    async (request) => {
      const [row] = await db
        .select({ value: infraConfig.value, visible: infraConfig.visible })
        .from(infraConfig)
        .where(notDeletedWhere(infraConfig, eq(infraConfig.key, request.query.key)));
      if (!row || !row.visible) return ok(null);
      return ok(row.value);
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:config:create')],
      schema: {
        tags: ['参数配置'],
        body: z.object({
          category: z.string().min(1).max(64).default('system'),
          name: z.string().min(1).max(64),
          key: z.string().min(1).max(128),
          value: z.string().min(1).max(512),
          visible: z.boolean().default(true),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const [created] = await db
        .insert(infraConfig)
        .values({ ...request.body, ...auditCreateFields() })
        .returning({ id: infraConfig.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:config:update')],
      schema: {
        tags: ['参数配置'],
        body: z.object({
          id: z.number().int().positive(),
          category: z.string().min(1).max(64).default('system'),
          name: z.string().min(1).max(64),
          value: z.string().min(1).max(512).optional(),
          visible: z.boolean().default(true),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, value, ...rest } = request.body;
      await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: infraConfig.id, visible: infraConfig.visible })
          .from(infraConfig)
          .where(notDeletedWhere(infraConfig, eq(infraConfig.id, id)))
          .for('update')
          .limit(1);
        if (!existing) throw new BizError(404, '参数配置不存在', 404);
        if (!existing.visible && rest.visible && value === undefined) {
          throw new BizError(400, '将隐藏参数改为可见时必须重新填写参数值');
        }
        const updatePayload = {
          ...rest,
          ...(value !== undefined ? { value } : {}),
          ...auditUpdateFields(),
        };
        const updated = await tx
          .update(infraConfig)
          .set(updatePayload)
          .where(notDeletedWhere(infraConfig, eq(infraConfig.id, id)))
          .returning({ id: infraConfig.id });
        if (updated.length === 0) throw new BizError(404, '参数配置不存在', 404);
      });
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:config:delete')],
      schema: {
        tags: ['参数配置'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(infraConfig)
        .set(softDeleteValues())
        .where(notDeletedWhere(infraConfig, eq(infraConfig.id, request.query.id)))
        .returning({ id: infraConfig.id });
      if (deleted.length === 0) throw new BizError(404, '参数配置不存在', 404);
      return ok(true);
    }
  );
};
