import { count, desc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import { sseManager } from '@/framework/sse/sse-manager';
import { sysNotifyMessage } from '@/modules/system/notify/schema';
import { sysUser } from '@/modules/system/user/schema';
import { sysNotice } from './schema';

const noticeItemSchema = z.object({
  id: z.number(),
  title: z.string(),
  type: z.number(),
  content: z.string(),
  status: z.number(),
  creator: z.string(),
  createTime: z.string(),
});

export const noticeRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('system:notice:query')],
      schema: {
        tags: ['通知公告'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          title: z.string().optional(),
          type: z.coerce.number().int().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(noticeItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, title, type, status } = request.query;
      const whereClause = tenantWhere(
        sysNotice,
        title ? ilike(sysNotice.title, `%${escapeLike(title)}%`) : undefined,
        type !== undefined ? eq(sysNotice.type, type) : undefined,
        status !== undefined ? eq(sysNotice.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysNotice).where(whereClause);
      const rows = await db
        .select()
        .from(sysNotice)
        .where(whereClause)
        .orderBy(desc(sysNotice.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          title: r.title,
          type: r.type,
          content: r.content,
          status: r.status,
          creator: r.creator,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePermission('system:notice:create')],
      schema: {
        tags: ['通知公告'],
        body: z.object({
          title: z.string().min(1).max(128),
          type: z.number().int().min(1).max(2).default(1),
          content: z.string().min(1),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [created] = await db
        .insert(sysNotice)
        .values({ ...request.body, tenantId, ...auditCreateFields() })
        .returning({ id: sysNotice.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePermission('system:notice:update')],
      schema: {
        tags: ['通知公告'],
        body: z.object({
          id: z.number().int().positive(),
          title: z.string().min(1).max(128),
          type: z.number().int().min(1).max(2).default(1),
          content: z.string().min(1),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...body } = request.body;
      const updated = await db
        .update(sysNotice)
        .set({ ...body, ...auditUpdateFields() })
        .where(tenantWhere(sysNotice, eq(sysNotice.id, id)))
        .returning({ id: sysNotice.id });
      if (updated.length === 0) throw new BizError(404, '公告不存在', 404);
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('system:notice:delete')],
      schema: {
        tags: ['通知公告'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(sysNotice)
        .set(softDeleteValues())
        .where(tenantWhere(sysNotice, eq(sysNotice.id, request.query.id)))
        .returning({ id: sysNotice.id });
      if (deleted.length === 0) throw new BizError(404, '公告不存在', 404);
      return ok(true);
    }
  );

  app.post(
    '/push',
    {
      preHandler: [requirePermission('system:notice:update')],
      schema: {
        tags: ['通知公告'],
        body: z.object({ id: z.number().int().positive() }),
        response: { 200: okSchema(z.object({ pushedCount: z.number() })) },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [notice] = await db
        .select()
        .from(sysNotice)
        .where(tenantWhere(sysNotice, eq(sysNotice.id, request.body.id)));
      if (!notice) throw new BizError(404, '公告不存在', 404);

      const activeUsers = await db
        .select({ id: sysUser.id })
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.status, 0)));

      let pushedCount = 0;
      const auditFields = auditCreateFields();
      const PUSH_BATCH_SIZE = 500;

      for (let i = 0; i < activeUsers.length; i += PUSH_BATCH_SIZE) {
        const batch = activeUsers.slice(i, i + PUSH_BATCH_SIZE);
        const inserted = await db
          .insert(sysNotifyMessage)
          .values(
            batch.map((u) => ({
              userId: u.id,
              title: notice.title,
              content: notice.content,
              readStatus: false,
              tenantId,
              ...auditFields,
            }))
          )
          .returning();

        await sseManager.publishBatch(
          app.redis,
          inserted.map((msg) => ({
            tenantId,
            userId: msg.userId,
            event: 'notify',
            data: {
              id: msg.id,
              title: msg.title,
              content: msg.content,
              readStatus: false,
              createTime: toIso(msg.createTime),
            },
          }))
        );
        pushedCount += inserted.length;
      }

      return ok({ pushedCount });
    }
  );
};
