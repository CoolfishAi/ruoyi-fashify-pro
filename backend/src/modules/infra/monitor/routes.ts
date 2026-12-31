import os from 'node:os';
import { count, desc, gte } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db, pool } from '@/framework/database';
import { notDeletedWhere, tenantWhere } from '@/framework/database/tenant-repository';
import { ok } from '@/framework/response';
import { okSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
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
      const sevenDaysAgo = new Date(Date.now() - 6 * 86400 * 1000);
      sevenDaysAgo.setHours(0, 0, 0, 0);

      const [
        [{ total: users }],
        [{ total: roles }],
        [{ total: tenants }],
        [{ total: configs }],
        [{ total: files }],
        [{ total: jobs }],
        onlineSessions,
        recentLogRows,
        recentOps,
        recentLogins,
      ] = await Promise.all([
        db.select({ total: count() }).from(sysUser).where(tenantWhere(sysUser)),
        db.select({ total: count() }).from(sysRole).where(tenantWhere(sysRole)),
        db.select({ total: count() }).from(sysTenant).where(notDeletedWhere(sysTenant)),
        db.select({ total: count() }).from(infraConfig).where(notDeletedWhere(infraConfig)),
        db.select({ total: count() }).from(infraFile).where(tenantWhere(infraFile)),
        db.select({ total: count() }).from(infraJob).where(notDeletedWhere(infraJob)),
        listOnlineSessions(app.redis, authUser.tenantId, authUser.isPlatformAdmin),
        db
          .select()
          .from(infraOperateLog)
          .where(tenantWhere(infraOperateLog))
          .orderBy(desc(infraOperateLog.id))
          .limit(8),
        db
          .select({ createTime: infraOperateLog.createTime })
          .from(infraOperateLog)
          .where(tenantWhere(infraOperateLog, gte(infraOperateLog.createTime, sevenDaysAgo))),
        db
          .select({ createTime: infraLoginLog.createTime })
          .from(infraLoginLog)
          .where(tenantWhere(infraLoginLog, gte(infraLoginLog.createTime, sevenDaysAgo))),
      ]);

      const dayBuckets = new Map<string, { operates: number; logins: number }>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400 * 1000).toISOString().slice(0, 10);
        dayBuckets.set(d, { operates: 0, logins: 0 });
      }
      for (const row of recentOps) {
        const day = toIso(row.createTime).slice(0, 10);
        const bucket = dayBuckets.get(day);
        if (bucket) bucket.operates++;
      }
      for (const row of recentLogins) {
        const day = toIso(row.createTime).slice(0, 10);
        const bucket = dayBuckets.get(day);
        if (bucket) bucket.logins++;
      }

      return ok({
        counts: {
          users,
          roles,
          tenants: authUser.isPlatformAdmin ? tenants : 1,
          configs: authUser.isPlatformAdmin ? configs : 0,
          files,
          jobs: authUser.isPlatformAdmin ? jobs : 0,
          onlineUsers: onlineSessions.length,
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
