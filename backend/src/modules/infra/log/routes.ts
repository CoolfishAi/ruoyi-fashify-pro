import { count, desc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db } from '@/framework/database';
import { escapeLike, tenantWhere } from '@/framework/database/tenant-repository';
import { exportToExcelStream } from '@/framework/excel';
import { pageResult } from '@/framework/response';
import { pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import { infraLoginLog, infraOperateLog } from './schema';

const operateLogItemSchema = z.object({
  id: z.number(),
  userId: z.number(),
  username: z.string(),
  module: z.string(),
  method: z.string(),
  url: z.string(),
  ip: z.string(),
  userAgent: z.string(),
  duration: z.number(),
  resultCode: z.number(),
  detail: z.string(),
  createTime: z.string(),
});

const loginLogItemSchema = z.object({
  id: z.number(),
  userId: z.number(),
  username: z.string(),
  result: z.number(),
  message: z.string(),
  ip: z.string(),
  userAgent: z.string(),
  createTime: z.string(),
});

export const logRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('infra:log:query')],
      schema: {
        tags: ['审计日志'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          module: z.string().optional(),
          username: z.string().optional(),
          method: z.string().optional(),
          resultCode: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(operateLogItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, module, username, method, resultCode } = request.query;
      const whereClause = tenantWhere(
        infraOperateLog,
        module ? ilike(infraOperateLog.module, `%${escapeLike(module)}%`) : undefined,
        username ? ilike(infraOperateLog.username, `%${escapeLike(username)}%`) : undefined,
        method ? eq(infraOperateLog.method, method.toUpperCase()) : undefined,
        resultCode !== undefined ? eq(infraOperateLog.resultCode, resultCode) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraOperateLog).where(whereClause);
      const rows = await db
        .select()
        .from(infraOperateLog)
        .where(whereClause)
        .orderBy(desc(infraOperateLog.createTime), desc(infraOperateLog.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          username: r.username,
          module: r.module,
          method: r.method,
          url: r.url,
          ip: r.ip,
          userAgent: r.userAgent,
          duration: r.duration,
          resultCode: r.resultCode,
          detail: r.detail,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/export',
    {
      preHandler: [requirePermission('infra:log:export')],
      schema: {
        tags: ['审计日志'],
        querystring: z.object({
          module: z.string().optional(),
          username: z.string().optional(),
          method: z.string().optional(),
        }),
      },
    },
    async (request, reply) => {
      const { module, username, method } = request.query;
      const rows = await db
        .select()
        .from(infraOperateLog)
        .where(
          tenantWhere(
            infraOperateLog,
            module ? ilike(infraOperateLog.module, `%${escapeLike(module)}%`) : undefined,
            username ? ilike(infraOperateLog.username, `%${escapeLike(username)}%`) : undefined,
            method ? eq(infraOperateLog.method, method) : undefined
          )
        )
        .orderBy(desc(infraOperateLog.createTime), desc(infraOperateLog.id))
        .limit(5000);

      const stream = exportToExcelStream(
        '操作日志',
        [
          { header: 'ID', key: 'id', width: 10 },
          { header: '操作人', key: 'username', width: 16 },
          { header: '模块', key: 'module', width: 20 },
          { header: '方法', key: 'method', width: 10 },
          { header: '地址', key: 'url', width: 40 },
          { header: 'IP', key: 'ip', width: 18 },
          { header: '耗时(ms)', key: 'duration', width: 12 },
          { header: '结果码', key: 'resultCode', width: 12 },
          { header: '时间', key: 'createTime', width: 26 },
        ],
        rows.map((r) => ({
          id: r.id,
          username: r.username,
          module: r.module,
          method: r.method,
          url: r.url,
          ip: r.ip,
          duration: r.duration,
          resultCode: r.resultCode,
          createTime: toIso(r.createTime),
        }))
      );

      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', 'attachment; filename="operate-logs.xlsx"');
      return reply.send(stream);
    }
  );

  app.get(
    '/login-page',
    {
      preHandler: [requirePermission('infra:log:query')],
      schema: {
        tags: ['审计日志'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          username: z.string().optional(),
          result: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(loginLogItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, username, result } = request.query;
      const whereClause = tenantWhere(
        infraLoginLog,
        username ? ilike(infraLoginLog.username, `%${escapeLike(username)}%`) : undefined,
        result !== undefined ? eq(infraLoginLog.result, result) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraLoginLog).where(whereClause);
      const rows = await db
        .select()
        .from(infraLoginLog)
        .where(whereClause)
        .orderBy(desc(infraLoginLog.createTime), desc(infraLoginLog.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          username: r.username,
          result: r.result,
          message: r.message,
          ip: r.ip,
          userAgent: r.userAgent,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/login-export',
    {
      preHandler: [requirePermission('infra:log:export')],
      schema: {
        tags: ['审计日志'],
        querystring: z.object({ username: z.string().optional() }),
      },
    },
    async (request, reply) => {
      const rows = await db
        .select()
        .from(infraLoginLog)
        .where(
          tenantWhere(
            infraLoginLog,
            request.query.username ? ilike(infraLoginLog.username, `%${escapeLike(request.query.username)}%`) : undefined
          )
        )
        .orderBy(desc(infraLoginLog.createTime), desc(infraLoginLog.id))
        .limit(5000);

      const stream = exportToExcelStream(
        '登录日志',
        [
          { header: 'ID', key: 'id', width: 10 },
          { header: '用户名', key: 'username', width: 18 },
          { header: '结果码', key: 'result', width: 14 },
          { header: '消息', key: 'message', width: 26 },
          { header: 'IP', key: 'ip', width: 18 },
          { header: '时间', key: 'createTime', width: 26 },
        ],
        rows.map((r) => ({
          id: r.id,
          username: r.username,
          result: r.result,
          message: r.message,
          ip: r.ip,
          createTime: toIso(r.createTime),
        }))
      );

      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', 'attachment; filename="login-logs.xlsx"');
      return reply.send(stream);
    }
  );
};
