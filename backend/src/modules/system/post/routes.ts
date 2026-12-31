import { asc, count, desc, eq, ilike } from 'drizzle-orm';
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
import { sysPost } from './schema';

const postItemSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  sort: z.number(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

export const postRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('system:post:query')],
      schema: {
        tags: ['岗位管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          code: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(postItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, code, status } = request.query;
      const whereClause = tenantWhere(
        sysPost,
        name ? ilike(sysPost.name, `%${escapeLike(name)}%`) : undefined,
        code ? ilike(sysPost.code, `%${escapeLike(code)}%`) : undefined,
        status !== undefined ? eq(sysPost.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysPost).where(whereClause);
      const rows = await db
        .select()
        .from(sysPost)
        .where(whereClause)
        .orderBy(asc(sysPost.sort), desc(sysPost.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          sort: p.sort,
          status: p.status,
          remark: p.remark,
          createTime: toIso(p.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/simple-list',
    {
      preHandler: [requirePermission('system:post:query')],
      schema: {
        tags: ['岗位管理'],
        response: {
          200: okSchema(z.array(z.object({ id: z.number(), code: z.string(), name: z.string() }))),
        },
      },
    },
    async () => {
      const rows = await db
        .select({ id: sysPost.id, code: sysPost.code, name: sysPost.name })
        .from(sysPost)
        .where(tenantWhere(sysPost, eq(sysPost.status, 0)))
        .orderBy(asc(sysPost.sort), asc(sysPost.id));
      return ok(rows);
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePermission('system:post:create')],
      schema: {
        tags: ['岗位管理'],
        body: z.object({
          code: z.string().min(1).max(64),
          name: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [created] = await db
        .insert(sysPost)
        .values({ ...request.body, tenantId, ...auditCreateFields() })
        .returning({ id: sysPost.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePermission('system:post:update')],
      schema: {
        tags: ['岗位管理'],
        body: z.object({
          id: z.number().int().positive(),
          code: z.string().min(1).max(64),
          name: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...body } = request.body;
      const updated = await db
        .update(sysPost)
        .set({ ...body, ...auditUpdateFields() })
        .where(tenantWhere(sysPost, eq(sysPost.id, id)))
        .returning({ id: sysPost.id });
      if (updated.length === 0) throw new BizError(404, '岗位不存在', 404);
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('system:post:delete')],
      schema: {
        tags: ['岗位管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(sysPost)
        .set(softDeleteValues())
        .where(tenantWhere(sysPost, eq(sysPost.id, request.query.id)))
        .returning({ id: sysPost.id });
      if (deleted.length === 0) throw new BizError(404, '岗位不存在', 404);
      return ok(true);
    }
  );
};
