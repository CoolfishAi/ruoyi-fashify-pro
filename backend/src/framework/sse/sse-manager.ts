import { randomUUID } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type Redis from 'ioredis';
import { redisKeys } from '@/framework/security/constants';

interface SseClient {
  reply: FastifyReply;
  heartbeat: ReturnType<typeof setInterval>;
}

interface BroadcastPayload {
  tenantId: number;
  userId: number;
  event: string;
  data: unknown;
}

class SseManager {
  private readonly clients = new Map<string, Set<SseClient>>();
  private subRedis: Redis | null = null;

  private makeKey(tenantId: number, userId: number) {
    return `${tenantId}:${userId}`;
  }

  attachPubSub(redis: Redis) {
    if (this.subRedis) return;
    const sub = redis.duplicate();
    this.subRedis = sub;
    sub.on('error', () => {
      // prevent unhandled Redis error event from crashing process
    });
    sub.subscribe(redisKeys.notifyChannel()).catch(() => {});
    sub.on('message', (_channel, raw) => {
      try {
        const parsed = JSON.parse(raw) as BroadcastPayload;
        this.deliverLocal(parsed.tenantId, parsed.userId, parsed.event, parsed.data);
      } catch {
        // ignore invalid pubsub message
      }
    });
  }

  async issueTicket(redis: Redis, tenantId: number, userId: number): Promise<string> {
    const ticket = randomUUID();
    await redis.set(redisKeys.sseTicket(ticket), JSON.stringify({ tenantId, userId }), 'EX', 30);
    return ticket;
  }

  async consumeTicket(redis: Redis, ticket: string): Promise<{ tenantId: number; userId: number } | null> {
    const key = redisKeys.sseTicket(ticket);
    const raw = await redis.getdel(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as { tenantId: number; userId: number };
    } catch {
      return null;
    }
  }

  add(tenantId: number, userId: number, reply: FastifyReply) {
    const key = this.makeKey(tenantId, userId);
    const set = this.clients.get(key) ?? new Set<SseClient>();
    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(': ping\n\n');
      } catch {
        this.remove(tenantId, userId, client);
      }
    }, 25_000);
    heartbeat.unref?.();

    const client: SseClient = { reply, heartbeat };
    set.add(client);
    this.clients.set(key, set);

    reply.raw.on('close', () => {
      this.remove(tenantId, userId, client);
    });
  }

  remove(tenantId: number, userId: number, client: SseClient) {
    clearInterval(client.heartbeat);
    const key = this.makeKey(tenantId, userId);
    const set = this.clients.get(key);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.clients.delete(key);
  }

  async publish(redis: Redis, tenantId: number, userId: number, event: string, data: unknown) {
    const payload: BroadcastPayload = { tenantId, userId, event, data };
    if (this.subRedis) {
      await redis.publish(redisKeys.notifyChannel(), JSON.stringify(payload));
    } else {
      this.deliverLocal(tenantId, userId, event, data);
    }
  }

  deliverLocal(tenantId: number, userId: number, event: string, data: unknown) {
    const set = this.clients.get(this.makeKey(tenantId, userId));
    if (!set) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of set) {
      try {
        client.reply.raw.write(frame);
      } catch {
        this.remove(tenantId, userId, client);
      }
    }
  }

  async closeAll() {
    for (const set of this.clients.values()) {
      for (const client of set) {
        clearInterval(client.heartbeat);
        try {
          client.reply.raw.end();
        } catch {
          // ignore
        }
      }
    }
    this.clients.clear();
    if (this.subRedis) {
      const sub = this.subRedis;
      this.subRedis = null;
      await sub.quit().catch(() => {});
    }
  }
}

export const sseManager = new SseManager();
