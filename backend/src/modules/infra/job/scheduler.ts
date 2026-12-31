import { Cron } from 'croner';
import { and, eq, lt } from 'drizzle-orm';
import type Redis from 'ioredis';
import { db } from '@/framework/database';
import { redisKeys } from '@/framework/security/constants';
import { infraOperateLog } from '@/modules/infra/log/schema';
import { infraJob, infraJobLog } from './schema';

export type JobHandlerFn = (param: string, redis: Redis) => Promise<string>;

const JOB_HANDLERS: Record<string, { label: string; fn: JobHandlerFn }> = {
  demoHeartbeat: {
    label: '心跳演示任务',
    fn: async (param) => `Heartbeat OK at ${new Date().toISOString()} (param=${param || '{}'})`,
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
      const removed = await db
        .delete(infraOperateLog)
        .where(lt(infraOperateLog.createTime, cutoff))
        .returning({ id: infraOperateLog.id });
      return `Cleaned ${removed.length} operate logs older than ${retentionDays} days`;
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
  private redis: Redis | null = null;

  async start(redis: Redis) {
    this.redis = redis;
    if (process.env.NODE_ENV === 'test') return;
    const jobs = await db
      .select()
      .from(infraJob)
      .where(and(eq(infraJob.deleted, false), eq(infraJob.status, 0)));
    for (const job of jobs) {
      this.schedule(job);
    }
  }

  schedule(job: { id: number; handlerName: string; handlerParam: string; cronExpression: string; status: number }) {
    this.unschedule(job.id);
    if (process.env.NODE_ENV === 'test' || job.status !== 0) return;
    if (!validateCronExpression(job.cronExpression)) return;

    const task = new Cron(job.cronExpression, async () => {
      if (!this.redis) return;
      const lockKey = redisKeys.jobLock(job.id);
      const acquired = await this.redis.set(lockKey, '1', 'PX', 55_000, 'NX');
      if (!acquired) return;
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

  async executeOnce(jobId: number, redis: Redis): Promise<{ status: number; duration: number; result: string }> {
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

    try {
      if (!handler) {
        throw new Error(`Unknown handler: ${job.handlerName}`);
      }
      result = await handler.fn(job.handlerParam, redis);
    } catch (err) {
      status = 1;
      result = err instanceof Error ? err.message : String(err);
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
  }

  stopAll() {
    for (const task of this.timers.values()) {
      task.stop();
    }
    this.timers.clear();
  }
}

export const jobScheduler = new JobScheduler();
