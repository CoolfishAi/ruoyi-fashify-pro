import { and, asc, count, desc, eq, ilike } from 'drizzle-orm';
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
import { redisKeys } from '@/framework/security/constants';
import { invalidateByPattern } from '@/framework/security/session';
import { sysDictData, sysDictType } from './schema';

const dictTypeSchema = z.object({
  id: z.number(),
  name: z.string(),
  type: z.string(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

const dictDataSchema = z.object({
  id: z.number(),
  dictType: z.string(),
  label: z.string(),
  value: z.string(),
  colorType: z.string(),
  cssClass: z.string(),
  sort: z.number(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

export const dictRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/type/page',
    {
      preHandler: [requirePermission('system:dict:query')],
      schema: {
        tags: ['字典管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          type: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(dictTypeSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, type, status } = request.query;
      const whereClause = notDeletedWhere(
        sysDictType,
        name ? ilike(sysDictType.name, `%${escapeLike(name)}%`) : undefined,
        type ? ilike(sysDictType.type, `%${escapeLike(type)}%`) : undefined,
        status !== undefined ? eq(sysDictType.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysDictType).where(whereClause);
      const rows = await db
        .select()
        .from(sysDictType)
        .where(whereClause)
        .orderBy(desc(sysDictType.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          type: r.type,
          status: r.status,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.post(
    '/type/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:create')],
      schema: {
        tags: ['字典管理'],
        body: z.object({
          name: z.string().min(1).max(64),
          type: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const [created] = await db
        .insert(sysDictType)
        .values({ ...request.body, ...auditCreateFields() })
        .returning({ id: sysDictType.id });
      await app.redis.del(redisKeys.dictCache(request.body.type));
      return ok({ id: created.id });
    }
  );

  app.put(
    '/type/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:update')],
      schema: {
        tags: ['字典管理'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...body } = request.body;
      const updated = await db
        .update(sysDictType)
        .set({ ...body, ...auditUpdateFields() })
        .where(notDeletedWhere(sysDictType, eq(sysDictType.id, id)))
        .returning({ type: sysDictType.type });
      if (updated.length === 0) throw new BizError(404, '字典类型不存在', 404);
      await app.redis.del(redisKeys.dictCache(updated[0].type));
      return ok(true);
    }
  );

  app.delete(
    '/type/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:delete')],
      schema: {
        tags: ['字典管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(sysDictType)
        .set(softDeleteValues())
        .where(notDeletedWhere(sysDictType, eq(sysDictType.id, request.query.id)))
        .returning({ type: sysDictType.type });
      if (deleted.length === 0) throw new BizError(404, '字典类型不存在', 404);
      await app.redis.del(redisKeys.dictCache(deleted[0].type));
      return ok(true);
    }
  );

  app.get(
    '/data/page',
    {
      preHandler: [requirePermission('system:dict:query')],
      schema: {
        tags: ['字典管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(20),
          dictType: z.string().min(1),
          label: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(dictDataSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, dictType, label, status } = request.query;
      const whereClause = notDeletedWhere(
        sysDictData,
        eq(sysDictData.dictType, dictType),
        label ? ilike(sysDictData.label, `%${escapeLike(label)}%`) : undefined,
        status !== undefined ? eq(sysDictData.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysDictData).where(whereClause);
      const rows = await db
        .select()
        .from(sysDictData)
        .where(whereClause)
        .orderBy(asc(sysDictData.sort), asc(sysDictData.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          dictType: r.dictType,
          label: r.label,
          value: r.value,
          colorType: r.colorType,
          cssClass: r.cssClass,
          sort: r.sort,
          status: r.status,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/data/list-by-type',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['字典管理'],
        querystring: z.object({ dictType: z.string().min(1) }),
        response: { 200: okSchema(z.array(dictDataSchema)) },
      },
    },
    async (request) => {
      const { dictType } = request.query;
      const cacheKey = redisKeys.dictCache(dictType);
      const cached = await app.redis.get(cacheKey);
      if (cached) {
        try {
          return ok(JSON.parse(cached) as Array<z.infer<typeof dictDataSchema>>);
        } catch {
          await app.redis.del(cacheKey);
        }
      }

      const [activeType] = await db
        .select({ id: sysDictType.id })
        .from(sysDictType)
        .where(and(eq(sysDictType.type, dictType), eq(sysDictType.deleted, false), eq(sysDictType.status, 0)))
        .limit(1);
      if (!activeType) {
        return ok([]);
      }

      const rows = await db
        .select()
        .from(sysDictData)
        .where(and(eq(sysDictData.dictType, dictType), eq(sysDictData.deleted, false), eq(sysDictData.status, 0)))
        .orderBy(asc(sysDictData.sort), asc(sysDictData.id));

      const data = rows.map((r) => ({
        id: r.id,
        dictType: r.dictType,
        label: r.label,
        value: r.value,
        colorType: r.colorType,
        cssClass: r.cssClass,
        sort: r.sort,
        status: r.status,
        remark: r.remark,
        createTime: toIso(r.createTime),
      }));

      await app.redis.set(cacheKey, JSON.stringify(data), 'EX', 600);
      return ok(data);
    }
  );

  app.post(
    '/data/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:create')],
      schema: {
        tags: ['字典管理'],
        body: z.object({
          dictType: z.string().min(1).max(64),
          label: z.string().min(1).max(64),
          value: z.string().min(1).max(64),
          colorType: z.string().max(32).default(''),
          cssClass: z.string().max(64).default(''),
          sort: z.number().int().default(0),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const [created] = await db
        .insert(sysDictData)
        .values({ ...request.body, ...auditCreateFields() })
        .returning({ id: sysDictData.id });
      await app.redis.del(redisKeys.dictCache(request.body.dictType));
      return ok({ id: created.id });
    }
  );

  app.put(
    '/data/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:update')],
      schema: {
        tags: ['字典管理'],
        body: z.object({
          id: z.number().int().positive(),
          label: z.string().min(1).max(64),
          value: z.string().min(1).max(64),
          colorType: z.string().max(32).default(''),
          cssClass: z.string().max(64).default(''),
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
        .update(sysDictData)
        .set({ ...body, ...auditUpdateFields() })
        .where(notDeletedWhere(sysDictData, eq(sysDictData.id, id)))
        .returning({ dictType: sysDictData.dictType });
      if (updated.length === 0) throw new BizError(404, '字典项不存在', 404);
      await app.redis.del(redisKeys.dictCache(updated[0].dictType));
      return ok(true);
    }
  );

  app.delete(
    '/data/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:delete')],
      schema: {
        tags: ['字典管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(sysDictData)
        .set(softDeleteValues())
        .where(notDeletedWhere(sysDictData, eq(sysDictData.id, request.query.id)))
        .returning({ dictType: sysDictData.dictType });
      if (deleted.length === 0) throw new BizError(404, '字典项不存在', 404);
      await app.redis.del(redisKeys.dictCache(deleted[0].dictType));
      return ok(true);
    }
  );

  app.post(
    '/refresh-cache',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:dict:update')],
      schema: {
        tags: ['字典管理'],
        response: { 200: booleanOkSchema },
      },
    },
    async () => {
      await invalidateByPattern(app.redis, redisKeys.dictPattern());
      return ok(true);
    }
  );
};
