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
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import {
  isValidJobHandler,
  jobScheduler,
  listJobHandlers,
  validateCronExpression,
} from './scheduler';
import { infraJob, infraJobLog } from './schema';

const jobItemSchema = z.object({
  id: z.number(),
  name: z.string(),
  handlerName: z.string(),
  handlerParam: z.string(),
  cronExpression: z.string(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

const jobLogItemSchema = z.object({
  id: z.number(),
  jobId: z.number(),
  handlerName: z.string(),
  handlerParam: z.string(),
  status: z.number(),
  duration: z.number(),
  result: z.string(),
  beginTime: z.string(),
  endTime: z.string(),
});

export const jobRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/handlers',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:query')],
      schema: {
        tags: ['定时任务'],
        response: {
          200: okSchema(z.array(z.object({ name: z.string(), label: z.string() }))),
        },
      },
    },
    async () => ok(listJobHandlers())
  );

  app.get(
    '/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:query')],
      schema: {
        tags: ['定时任务'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(jobItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, status } = request.query;
      const whereClause = notDeletedWhere(
        infraJob,
        name ? ilike(infraJob.name, `%${escapeLike(name)}%`) : undefined,
        status !== undefined ? eq(infraJob.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraJob).where(whereClause);
      const rows = await db
        .select()
        .from(infraJob)
        .where(whereClause)
        .orderBy(desc(infraJob.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          handlerName: r.handlerName,
          handlerParam: r.handlerParam,
          cronExpression: r.cronExpression,
          status: r.status,
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:create')],
      schema: {
        tags: ['定时任务'],
        body: z.object({
          name: z.string().min(1).max(64),
          handlerName: z.string().min(1).max(64),
          handlerParam: z.string().max(512).default(''),
          cronExpression: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(1),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      if (!isValidJobHandler(request.body.handlerName)) {
        throw new BizError(400, `未注册的任务处理器: ${request.body.handlerName}`);
      }
      if (!validateCronExpression(request.body.cronExpression)) {
        throw new BizError(400, 'Cron 表达式格式无效');
      }

      const [created] = await db
        .insert(infraJob)
        .values({ ...request.body, ...auditCreateFields() })
        .returning();
      await jobScheduler.syncJob(created.id, app.redis);
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:update')],
      schema: {
        tags: ['定时任务'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(64),
          handlerName: z.string().min(1).max(64),
          handlerParam: z.string().max(512).default(''),
          cronExpression: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(1),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...body } = request.body;
      if (!isValidJobHandler(body.handlerName)) {
        throw new BizError(400, `未注册的任务处理器: ${body.handlerName}`);
      }
      if (!validateCronExpression(body.cronExpression)) {
        throw new BizError(400, 'Cron 表达式格式无效');
      }

      const [updated] = await db
        .update(infraJob)
        .set({ ...body, ...auditUpdateFields() })
        .where(notDeletedWhere(infraJob, eq(infraJob.id, id)))
        .returning();
      if (!updated) throw new BizError(404, '定时任务不存在', 404);
      await jobScheduler.syncJob(updated.id, app.redis);
      return ok(true);
    }
  );

  app.put(
    '/update-status',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:update')],
      schema: {
        tags: ['定时任务'],
        body: z.object({
          id: z.number().int().positive(),
          status: z.number().int().min(0).max(1),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const [updated] = await db
        .update(infraJob)
        .set({ status: request.body.status, ...auditUpdateFields() })
        .where(notDeletedWhere(infraJob, eq(infraJob.id, request.body.id)))
        .returning();
      if (!updated) throw new BizError(404, '定时任务不存在', 404);
      await jobScheduler.syncJob(updated.id, app.redis);
      return ok(true);
    }
  );

  app.post(
    '/trigger',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:trigger')],
      schema: {
        tags: ['定时任务'],
        body: z.object({ id: z.number().int().positive() }),
        response: {
          200: okSchema(
            z.object({
              status: z.number(),
              duration: z.number(),
              result: z.string(),
            })
          ),
        },
      },
    },
    async (request) => {
      const outcome = await jobScheduler.executeOnce(request.body.id, app.redis);
      return ok(outcome);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:delete')],
      schema: {
        tags: ['定时任务'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(infraJob)
        .set(softDeleteValues())
        .where(notDeletedWhere(infraJob, eq(infraJob.id, request.query.id)))
        .returning({ id: infraJob.id });
      if (deleted.length === 0) throw new BizError(404, '定时任务不存在', 404);
      await jobScheduler.syncJob(request.query.id, app.redis);
      return ok(true);
    }
  );

  app.get(
    '/log/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:job:query')],
      schema: {
        tags: ['定时任务'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          jobId: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(jobLogItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, jobId } = request.query;
      const whereClause = notDeletedWhere(infraJobLog, jobId ? eq(infraJobLog.jobId, jobId) : undefined);
      const [{ total }] = await db.select({ total: count() }).from(infraJobLog).where(whereClause);
      const rows = await db
        .select()
        .from(infraJobLog)
        .where(whereClause)
        .orderBy(desc(infraJobLog.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          jobId: r.jobId,
          handlerName: r.handlerName,
          handlerParam: r.handlerParam,
          status: r.status,
          duration: r.duration,
          result: r.result,
          beginTime: toIso(r.beginTime),
          endTime: toIso(r.endTime),
        })),
        total
      );
    }
  );
};
