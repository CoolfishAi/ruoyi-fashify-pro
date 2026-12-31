import { and, count, desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import { auditCreateFields, auditUpdateFields, tenantWhere } from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission } from '@/framework/security/auth';
import { sseManager } from '@/framework/sse/sse-manager';
import { sysUser } from '@/modules/system/user/schema';
import { sysNotifyMessage } from './schema';

const notifyItemSchema = z.object({
  id: z.number(),
  userId: z.number(),
  title: z.string(),
  content: z.string(),
  readStatus: z.boolean(),
  readTime: z.string(),
  createTime: z.string(),
});

export const notifyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/my-list',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['站内通知'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(50).default(20),
          readStatus: z.enum(['true', 'false']).optional(),
        }),
        response: { 200: pageSchema(notifyItemSchema) },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const { pageNo, pageSize, readStatus } = request.query;
      const whereClause = tenantWhere(
        sysNotifyMessage,
        eq(sysNotifyMessage.userId, authUser.userId),
        readStatus !== undefined ? eq(sysNotifyMessage.readStatus, readStatus === 'true') : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysNotifyMessage).where(whereClause);
      const rows = await db
        .select()
        .from(sysNotifyMessage)
        .where(whereClause)
        .orderBy(desc(sysNotifyMessage.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          title: r.title,
          content: r.content,
          readStatus: r.readStatus,
          readTime: toIso(r.readTime),
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/unread-count',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['站内通知'],
        response: { 200: okSchema(z.number()) },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [{ total }] = await db
        .select({ total: count() })
        .from(sysNotifyMessage)
        .where(
          tenantWhere(
            sysNotifyMessage,
            eq(sysNotifyMessage.userId, authUser.userId),
            eq(sysNotifyMessage.readStatus, false)
          )
        );
      return ok(total);
    }
  );

  app.put(
    '/mark-read',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['站内通知'],
        body: z.object({ id: z.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      await db
        .update(sysNotifyMessage)
        .set({ readStatus: true, readTime: new Date(), ...auditUpdateFields() })
        .where(
          and(
            eq(sysNotifyMessage.id, request.body.id),
            eq(sysNotifyMessage.userId, authUser.userId),
            eq(sysNotifyMessage.tenantId, authUser.tenantId),
            eq(sysNotifyMessage.deleted, false)
          )
        );
      return ok(true);
    }
  );

  app.put(
    '/mark-all-read',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['站内通知'],
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      await db
        .update(sysNotifyMessage)
        .set({ readStatus: true, readTime: new Date(), ...auditUpdateFields() })
        .where(
          and(
            eq(sysNotifyMessage.userId, authUser.userId),
            eq(sysNotifyMessage.tenantId, authUser.tenantId),
            eq(sysNotifyMessage.readStatus, false),
            eq(sysNotifyMessage.deleted, false)
          )
        );
      return ok(true);
    }
  );

  app.post(
    '/send',
    {
      preHandler: [requirePermission('system:notice:create')],
      schema: {
        tags: ['站内通知'],
        body: z.object({
          userId: z.number().int().positive(),
          title: z.string().min(1).max(128),
          content: z.string().min(1),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [targetUser] = await db
        .select({ id: sysUser.id })
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.id, request.body.userId)))
        .limit(1);
      if (!targetUser) {
        throw new BizError(404, '目标用户不存在', 404);
      }

      const [created] = await db
        .insert(sysNotifyMessage)
        .values({
          userId: request.body.userId,
          title: request.body.title,
          content: request.body.content,
          readStatus: false,
          tenantId,
          ...auditCreateFields(),
        })
        .returning();

      await sseManager.publish(app.redis, tenantId, request.body.userId, 'notify', {
        id: created.id,
        userId: created.userId,
        title: created.title,
        content: created.content,
        readStatus: false,
        readTime: '',
        createTime: toIso(created.createTime),
      });
      return ok({ id: created.id });
    }
  );

  app.post(
    '/sse-ticket',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['站内通知'],
        response: { 200: okSchema(z.object({ ticket: z.string() })) },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const ticket = await sseManager.issueTicket(app.redis, authUser.tenantId, authUser.userId);
      return ok({ ticket });
    }
  );

  app.get(
    '/sse',
    {
      schema: {
        tags: ['站内通知'],
        querystring: z.object({ ticket: z.string().min(1) }),
      },
    },
    async (request, reply) => {
      const identity = await sseManager.consumeTicket(app.redis, request.query.ticket);
      if (!identity) {
        throw new BizError(401, 'SSE 连接凭证无效或已过期', 401);
      }

      reply.hijack();
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      reply.raw.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseManager.add(identity.tenantId, identity.userId, reply);
    }
  );
};
