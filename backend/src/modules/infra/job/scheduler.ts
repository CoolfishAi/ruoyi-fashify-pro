import { randomUUID } from 'node:crypto';
import { Cron } from 'croner';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type Redis from 'ioredis';
import { db } from '@/framework/database';
import { redisKeys } from '@/framework/security/constants';
import { infraLoginLog, infraOperateLog } from '@/modules/infra/log/schema';
import { infraMsgLog } from '@/modules/infra/message/schema';
import { infraJob, infraJobLog } from './schema';

export type JobHandlerFn = (param: string, redis: Redis, signal?: AbortSignal) => Promise<string>;

const CLEANUP_BATCH_SIZE = 1000;
const DEFAULT_LOCK_TTL_MS = 60_000;
const DEFAULT_JOB_TIMEOUT_MS = 300_000;

function resolveJobTimeoutMs(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_JOB_TIMEOUT_MS;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1_000) return DEFAULT_JOB_TIMEOUT_MS;
  return parsed;
}

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const RENEW_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Job aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Job aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function deleteBatches(
  fetchBatchIds: () => Promise<Array<{ id: number }>>,
  deleteBatchIds: (ids: number[]) => Promise<number>
): Promise<number> {
  let totalRemoved = 0;
  for (;;) {
    const rows = await fetchBatchIds();
    if (rows.length === 0) break;
    const ids = rows.map((row) => row.id);
    totalRemoved += await deleteBatchIds(ids);
    if (rows.length < CLEANUP_BATCH_SIZE) break;
  }
  return totalRemoved;
}

const JOB_HANDLERS: Record<string, { label: string; fn: JobHandlerFn }> = {
  demoHeartbeat: {
    label: '心跳演示任务',
    fn: async (param, _redis, signal) => {
      let delayMs = 0;
      try {
        const parsed = JSON.parse(param || '{}') as { delayMs?: number };
        if (typeof parsed.delayMs === 'number' && parsed.delayMs > 0) {
          delayMs = Math.min(Math.floor(parsed.delayMs), 5_000);
        }
      } catch {
        // ignore invalid param
      }
      if (delayMs > 0) {
        await sleepWithSignal(delayMs, signal);
      }
      return `Heartbeat OK at ${new Date().toISOString()} (param=${param || '{}'})`;
    },
  },
  cleanExpiredLogs: {
    label: '清理过期操作日志',
    fn: async (param) => {
      let retentionDays = 30;
      try {
        const parsed = JSON.parse(param || '{}') as { retentionDays?: number };
        if (parsed.retentionDays && parsed.retentionDays >= 1) retentionDays = parsed.retentionDays;
      } catch {
        // use default
      }
      const cutoff = new Date(Date.now() - retentionDays * 86400 * 1000);
      const opRemoved = await deleteBatches(
        () =>
          db
            .select({ id: infraOperateLog.id })
            .from(infraOperateLog)
            .where(lt(infraOperateLog.createTime, cutoff))
            .limit(CLEANUP_BATCH_SIZE),
        async (ids) => {
          const res = await db.delete(infraOperateLog).where(inArray(infraOperateLog.id, ids));
          return res.rowCount ?? ids.length;
        }
      );
      const loginRemoved = await deleteBatches(
        () =>
          db
            .select({ id: infraLoginLog.id })
            .from(infraLoginLog)
            .where(lt(infraLoginLog.createTime, cutoff))
            .limit(CLEANUP_BATCH_SIZE),
        async (ids) => {
          const res = await db.delete(infraLoginLog).where(inArray(infraLoginLog.id, ids));
          return res.rowCount ?? ids.length;
        }
      );
      const jobRemoved = await deleteBatches(
        () =>
          db
            .select({ id: infraJobLog.id })
            .from(infraJobLog)
            .where(lt(infraJobLog.createTime, cutoff))
            .limit(CLEANUP_BATCH_SIZE),
        async (ids) => {
          const res = await db.delete(infraJobLog).where(inArray(infraJobLog.id, ids));
          return res.rowCount ?? ids.length;
        }
      );
      const msgRemoved = await deleteBatches(
        () =>
          db
            .select({ id: infraMsgLog.id })
            .from(infraMsgLog)
            .where(lt(infraMsgLog.createTime, cutoff))
            .limit(CLEANUP_BATCH_SIZE),
        async (ids) => {
          const res = await db.delete(infraMsgLog).where(inArray(infraMsgLog.id, ids));
          return res.rowCount ?? ids.length;
        }
      );
      return `Cleaned ${opRemoved} operate logs, ${loginRemoved} login logs, ${jobRemoved} job logs, ${msgRemoved} message logs older than ${retentionDays} days`;
    },
  },
  pingRedis: {
    label: 'Redis 健康探测',
    fn: async (_param, redis) => {
      const start = Date.now();
      const pong = await redis.ping();
      return `Redis ${pong} in ${Date.now() - start}ms`;
    },
  },
};

export function listJobHandlers() {
  return Object.entries(JOB_HANDLERS).map(([name, meta]) => ({ name, label: meta.label }));
}

export function isValidJobHandler(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(JOB_HANDLERS, name);
}

export function validateCronExpression(expr: string): boolean {
  try {
    const job = new Cron(expr, { paused: true });
    job.stop();
    return true;
  } catch {
    return false;
  }
}

class JobScheduler {
  private readonly timers = new Map<number, Cron>();
  private readonly reloadQueues = new Map<number, Promise<void>>();
  private redis: Redis | null = null;
  private subRedis: Redis | null = null;

  async start(redis: Redis) {
    this.redis = redis;
    if (process.env.NODE_ENV === 'test') return;

    if (!this.subRedis) {
      const sub = redis.duplicate();
      this.subRedis = sub;
      sub.on('error', () => {
        // prevent unhandled Redis error event from crashing process
      });
      sub.subscribe(redisKeys.jobSyncChannel()).catch(() => {});
      sub.on('message', (_channel, raw) => {
        try {
          const parsed = JSON.parse(raw) as { jobId?: number };
          if (typeof parsed.jobId === 'number') {
            this.enqueueReload(parsed.jobId).catch(() => {});
          }
        } catch {
          // ignore malformed sync message
        }
      });
    }

    const jobs = await db
      .select()
      .from(infraJob)
      .where(and(eq(infraJob.deleted, false), eq(infraJob.status, 0)));
    for (const job of jobs) {
      this.schedule(job);
    }
  }

  private enqueueReload(jobId: number): Promise<void> {
    const prev = this.reloadQueues.get(jobId) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(() => this.reloadJob(jobId))
      .finally(() => {
        if (this.reloadQueues.get(jobId) === next) {
          this.reloadQueues.delete(jobId);
        }
      });
    this.reloadQueues.set(jobId, next);
    return next;
  }

  async reloadJob(jobId: number) {
    const [job] = await db
      .select()
      .from(infraJob)
      .where(and(eq(infraJob.id, jobId), eq(infraJob.deleted, false)));
    if (!job || job.status !== 0) {
      this.unschedule(jobId);
      return;
    }
    this.schedule(job);
  }

  async syncJob(jobId: number, redis?: Redis) {
    await this.enqueueReload(jobId);
    const client = redis ?? this.redis;
    if (client) {
      await client.publish(redisKeys.jobSyncChannel(), JSON.stringify({ jobId })).catch(() => {});
    }
  }

  schedule(job: { id: number; handlerName: string; handlerParam: string; cronExpression: string; status: number }) {
    this.unschedule(job.id);
    if (process.env.NODE_ENV === 'test' || job.status !== 0) return;
    if (!validateCronExpression(job.cronExpression)) return;

    const task = new Cron(job.cronExpression, async () => {
      if (!this.redis) return;
      const tickSec = Math.floor(Date.now() / 1000);
      const tickClaimed = await this.redis.set(redisKeys.jobTick(job.id, tickSec), '1', 'EX', 10, 'NX');
      if (!tickClaimed) return;
      await this.executeOnce(job.id, this.redis);
    });
    this.timers.set(job.id, task);
  }

  unschedule(jobId: number) {
    const existing = this.timers.get(jobId);
    if (existing) {
      existing.stop();
      this.timers.delete(jobId);
    }
  }

  async executeOnce(
    jobId: number,
    redis: Redis,
    options?: { lockTtlMs?: number; timeoutMs?: number }
  ): Promise<{ status: number; duration: number; result: string }> {
    const lockKey = redisKeys.jobLock(jobId);
    const lockToken = randomUUID();
    const lockTtlMs = Math.max(options?.lockTtlMs ?? DEFAULT_LOCK_TTL_MS, 100);
    const timeoutMs = Math.max(options?.timeoutMs ?? resolveJobTimeoutMs(process.env.JOB_EXECUTION_TIMEOUT_MS), 50);
    const acquired = await redis.set(lockKey, lockToken, 'PX', lockTtlMs, 'NX');
    if (!acquired) {
      return { status: 1, duration: 0, result: 'Job is already running on another worker' };
    }

    const renewIntervalMs = Math.max(30, Math.floor(lockTtlMs / 3));
    const watchdog = setInterval(() => {
      redis.eval(RENEW_LOCK_LUA, 1, lockKey, lockToken, String(lockTtlMs)).catch(() => {});
    }, renewIntervalMs);
    watchdog.unref?.();

    try {
      const [job] = await db
        .select()
        .from(infraJob)
        .where(and(eq(infraJob.id, jobId), eq(infraJob.deleted, false)));
      if (!job) {
        return { status: 1, duration: 0, result: 'Job not found' };
      }

      const handler = JOB_HANDLERS[job.handlerName];
      const beginTime = new Date();
      let status = 0;
      let result = '';

      const controller = new AbortController();
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

      try {
        if (!handler) {
          throw new Error(`Unknown handler: ${job.handlerName}`);
        }
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timeoutTimer = setTimeout(() => {
            controller.abort();
            reject(new Error(`Job timed out after ${timeoutMs}ms`));
          }, timeoutMs);
          timeoutTimer.unref?.();
        });
        result = await Promise.race([handler.fn(job.handlerParam, redis, controller.signal), timeoutPromise]);
      } catch (err) {
        status = 1;
        result = err instanceof Error ? err.message : String(err);
      } finally {
        if (timeoutTimer) clearTimeout(timeoutTimer);
      }

      const endTime = new Date();
      const duration = endTime.getTime() - beginTime.getTime();

      await db.insert(infraJobLog).values({
        jobId: job.id,
        handlerName: job.handlerName,
        handlerParam: job.handlerParam,
        status,
        duration,
        result: result.slice(0, 2000),
        beginTime,
        endTime,
        creator: 'scheduler',
        updater: 'scheduler',
      });

      return { status, duration, result };
    } finally {
      clearInterval(watchdog);
      await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken).catch(() => {});
    }
  }

  async stopAll() {
    for (const task of this.timers.values()) {
      task.stop();
    }
    this.timers.clear();
    if (this.subRedis) {
      const sub = this.subRedis;
      this.subRedis = null;
      await sub.quit().catch(() => {});
    }
  }
}

export const jobScheduler = new JobScheduler();
