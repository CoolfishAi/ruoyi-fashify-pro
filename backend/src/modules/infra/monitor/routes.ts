import os from 'node:os';
import { count, desc, gte, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db, pool } from '@/framework/database';
import { notDeletedWhere, tenantWhere } from '@/framework/database/tenant-repository';
import { ok } from '@/framework/response';
import { okSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { buildDataScopeSql, resolveDataScope } from '@/framework/security/data-scope';
import { listOnlineSessions } from '@/framework/security/session';
import { infraConfig } from '@/modules/infra/config/schema';
import { infraFile } from '@/modules/infra/file/schema';
import { infraJob } from '@/modules/infra/job/schema';
import { infraLoginLog, infraOperateLog } from '@/modules/infra/log/schema';
import { sysRole } from '@/modules/system/role/schema';
import { sysTenant } from '@/modules/system/tenant/schema';
import { sysUser } from '@/modules/system/user/schema';

function parseRedisInfo(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx > 0) {
      result[line.slice(0, idx)] = line.slice(idx + 1).trim();
    }
  }
  return result;
}

export const monitorRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['系统监控'],
        response: {
          200: okSchema(
            z.object({
              status: z.string(),
              timestamp: z.string(),
              postgres: z.object({ ok: z.boolean(), latencyMs: z.number() }),
              redis: z.object({ ok: z.boolean(), latencyMs: z.number() }),
              docsEnabled: z.boolean(),
            })
          ),
        },
      },
    },
    async () => {
      const pgStart = Date.now();
      let pgOk = true;
      try {
        await pool.query('SELECT 1');
      } catch {
        pgOk = false;
      }
      const pgLatency = Date.now() - pgStart;

      const redisStart = Date.now();
      let redisOk = true;
      try {
        await app.redis.ping();
      } catch {
        redisOk = false;
      }
      const redisLatency = Date.now() - redisStart;

      const docsEnabled = process.env.ENABLE_DOCS === 'true' || process.env.NODE_ENV !== 'production';
      return ok({
        status: pgOk && redisOk ? 'ok' : 'degraded',
        timestamp: new Date().toISOString(),
        postgres: { ok: pgOk, latencyMs: pgLatency },
        redis: { ok: redisOk, latencyMs: redisLatency },
        docsEnabled,
      });
    }
  );

  app.get(
    '/overview',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['系统监控'],
        response: {
          200: okSchema(
            z.object({
              counts: z.object({
                users: z.number(),
                roles: z.number(),
                tenants: z.number(),
                configs: z.number(),
                files: z.number(),
                jobs: z.number(),
                onlineUsers: z.number(),
              }),
              recentLogs: z.array(
                z.object({
                  id: z.number(),
                  username: z.string(),
                  module: z.string(),
                  method: z.string(),
                  url: z.string(),
                  resultCode: z.number(),
                  duration: z.number(),
                  createTime: z.string(),
                })
              ),
              trend: z.array(
                z.object({
                  date: z.string(),
                  operates: z.number(),
                  logins: z.number(),
                })
              ),
            })
          ),
        },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const hasPerm = (perm: string) =>
        authUser.isPlatformAdmin ||
        authUser.permissions.includes('*:*:*') ||
        authUser.permissions.includes(perm);

      const canViewUsers = hasPerm('system:user:query');
      const canViewRoles = hasPerm('system:role:query');
      const canViewFiles = hasPerm('infra:file:query');
      const canViewLogs = hasPerm('infra:log:query');
      const canViewOnline = hasPerm('system:online:query');

      const sevenDaysAgo = new Date(Date.now() - 6 * 86400 * 1000);
      sevenDaysAgo.setUTCHours(0, 0, 0, 0);

      const userScopeSql = canViewUsers
        ? buildDataScopeSql(await resolveDataScope(authUser, app.redis), sysUser.deptId, sysUser.id)
        : undefined;

      const opDayExpr = sql<string>`to_char(date_trunc('day', ${infraOperateLog.createTime} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;
      const loginDayExpr = sql<string>`to_char(date_trunc('day', ${infraLoginLog.createTime} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;

      const [
        users,
        roles,
        tenants,
        configs,
        files,
        jobs,
        onlineUsers,
        recentLogRows,
        opTrendRows,
        loginTrendRows,
      ] = await Promise.all([
        canViewUsers
          ? db
              .select({ total: count() })
              .from(sysUser)
              .where(tenantWhere(sysUser, userScopeSql))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(0),
        canViewRoles
          ? db
              .select({ total: count() })
              .from(sysRole)
              .where(tenantWhere(sysRole))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(0),
        authUser.isPlatformAdmin
          ? db
              .select({ total: count() })
              .from(sysTenant)
              .where(notDeletedWhere(sysTenant))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(1),
        authUser.isPlatformAdmin
          ? db
              .select({ total: count() })
              .from(infraConfig)
              .where(notDeletedWhere(infraConfig))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(0),
        canViewFiles
          ? db
              .select({ total: count() })
              .from(infraFile)
              .where(tenantWhere(infraFile))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(0),
        authUser.isPlatformAdmin
          ? db
              .select({ total: count() })
              .from(infraJob)
              .where(notDeletedWhere(infraJob))
              .then((r) => r[0]?.total ?? 0)
          : Promise.resolve(0),
        canViewOnline
          ? listOnlineSessions(app.redis, authUser.tenantId, authUser.isPlatformAdmin).then((s) => s.length)
          : Promise.resolve(0),
        canViewLogs
          ? db
              .select()
              .from(infraOperateLog)
              .where(tenantWhere(infraOperateLog))
              .orderBy(desc(infraOperateLog.createTime), desc(infraOperateLog.id))
              .limit(8)
          : Promise.resolve([]),
        canViewLogs
          ? db
              .select({ day: opDayExpr, total: count() })
              .from(infraOperateLog)
              .where(tenantWhere(infraOperateLog, gte(infraOperateLog.createTime, sevenDaysAgo)))
              .groupBy(opDayExpr)
          : Promise.resolve([]),
        canViewLogs
          ? db
              .select({ day: loginDayExpr, total: count() })
              .from(infraLoginLog)
              .where(tenantWhere(infraLoginLog, gte(infraLoginLog.createTime, sevenDaysAgo)))
              .groupBy(loginDayExpr)
          : Promise.resolve([]),
      ]);

      const dayBuckets = new Map<string, { operates: number; logins: number }>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400 * 1000).toISOString().slice(0, 10);
        dayBuckets.set(d, { operates: 0, logins: 0 });
      }
      for (const row of opTrendRows) {
        const bucket = dayBuckets.get(row.day);
        if (bucket) bucket.operates = Number(row.total);
      }
      for (const row of loginTrendRows) {
        const bucket = dayBuckets.get(row.day);
        if (bucket) bucket.logins = Number(row.total);
      }

      return ok({
        counts: {
          users,
          roles,
          tenants,
          configs,
          files,
          jobs,
          onlineUsers,
        },
        recentLogs: recentLogRows.map((r) => ({
          id: r.id,
          username: r.username,
          module: r.module,
          method: r.method,
          url: r.url,
          resultCode: r.resultCode,
          duration: r.duration,
          createTime: toIso(r.createTime),
        })),
        trend: [...dayBuckets.entries()].map(([date, val]) => ({
          date: date.slice(5),
          operates: val.operates,
          logins: val.logins,
        })),
      });
    }
  );

  app.get(
    '/server',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:monitor:query')],
      schema: {
        tags: ['系统监控'],
        response: {
          200: okSchema(
            z.object({
              nodeVersion: z.string(),
              platform: z.string(),
              arch: z.string(),
              hostname: z.string(),
              uptimeSeconds: z.number(),
              cpuCores: z.number(),
              loadAvg: z.array(z.number()),
              memory: z.object({
                totalMb: z.number(),
                freeMb: z.number(),
                rssMb: z.number(),
                heapUsedMb: z.number(),
                heapTotalMb: z.number(),
              }),
            })
          ),
        },
      },
    },
    async () => {
      const mem = process.memoryUsage();
      const toMb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;
      return ok({
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        hostname: os.hostname(),
        uptimeSeconds: Math.floor(process.uptime()),
        cpuCores: os.cpus().length,
        loadAvg: os.loadavg().map((n) => Math.round(n * 100) / 100),
        memory: {
          totalMb: toMb(os.totalmem()),
          freeMb: toMb(os.freemem()),
          rssMb: toMb(mem.rss),
          heapUsedMb: toMb(mem.heapUsed),
          heapTotalMb: toMb(mem.heapTotal),
        },
      });
    }
  );

  app.get(
    '/redis',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('infra:monitor:query')],
      schema: {
        tags: ['系统监控'],
        response: {
          200: okSchema(
            z.object({
              version: z.string(),
              connectedClients: z.number(),
              usedMemoryHuman: z.string(),
              uptimeSeconds: z.number(),
              dbSize: z.number(),
              keyspaceHits: z.number(),
              keyspaceMisses: z.number(),
            })
          ),
        },
      },
    },
    async () => {
      const [infoRaw, dbSize] = await Promise.all([app.redis.info(), app.redis.dbsize()]);
      const info = parseRedisInfo(infoRaw);
      return ok({
        version: info.redis_version ?? 'unknown',
        connectedClients: Number(info.connected_clients ?? 0),
        usedMemoryHuman: info.used_memory_human ?? '0B',
        uptimeSeconds: Number(info.uptime_in_seconds ?? 0),
        dbSize,
        keyspaceHits: Number(info.keyspace_hits ?? 0),
        keyspaceMisses: Number(info.keyspace_misses ?? 0),
      });
    }
  );
};
