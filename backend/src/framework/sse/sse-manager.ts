import { randomUUID } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type Redis from 'ioredis';
import { redisKeys } from '@/framework/security/constants';

interface SseClient {
  reply: FastifyReply;
  heartbeat: ReturnType<typeof setInterval>;
}

type BroadcastMessage =
  | { action?: 'event'; tenantId: number; userId: number; event: string; data: unknown }
  | { action: 'disconnect'; tenantId: number; userId?: number };

const MAX_CONNECTIONS_PER_USER = 5;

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
        const parsed = JSON.parse(raw) as BroadcastMessage;
        if (parsed.action === 'disconnect') {
          if (parsed.userId !== undefined) {
            this.disconnectUserLocal(parsed.tenantId, parsed.userId);
          } else {
            this.disconnectTenantLocal(parsed.tenantId);
          }
          return;
        }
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

    while (set.size >= MAX_CONNECTIONS_PER_USER) {
      const oldest = set.values().next().value;
      if (!oldest) break;
      this.closeClient(tenantId, userId, oldest);
    }

    const heartbeat = setInterval(() => {
      if (reply.raw.destroyed || reply.raw.writableEnded) {
        this.remove(tenantId, userId, client);
        return;
      }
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

    const cleanup = () => this.remove(tenantId, userId, client);
    reply.raw.on('close', cleanup);
    reply.raw.on('error', cleanup);
  }

  private closeClient(tenantId: number, userId: number, client: SseClient) {
    this.remove(tenantId, userId, client);
    try {
      if (!client.reply.raw.destroyed && !client.reply.raw.writableEnded) {
        client.reply.raw.end();
      }
    } catch {
      // ignore closed stream errors
    }
  }

  remove(tenantId: number, userId: number, client: SseClient) {
    clearInterval(client.heartbeat);
    const key = this.makeKey(tenantId, userId);
    const set = this.clients.get(key);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.clients.delete(key);
  }

  disconnectUserLocal(tenantId: number, userId: number) {
    const set = this.clients.get(this.makeKey(tenantId, userId));
    if (!set) return;
    for (const client of [...set]) {
      this.closeClient(tenantId, userId, client);
    }
  }

  disconnectTenantLocal(tenantId: number) {
    const prefix = `${tenantId}:`;
    for (const [key, set] of [...this.clients.entries()]) {
      if (!key.startsWith(prefix)) continue;
      const userId = Number(key.slice(prefix.length));
      for (const client of [...set]) {
        this.closeClient(tenantId, userId, client);
      }
    }
  }

  async disconnectUser(redis: Redis, tenantId: number, userId: number) {
    this.disconnectUserLocal(tenantId, userId);
    if (this.subRedis) {
      const msg: BroadcastMessage = { action: 'disconnect', tenantId, userId };
      await redis.publish(redisKeys.notifyChannel(), JSON.stringify(msg)).catch(() => {});
    }
  }

  async disconnectTenant(redis: Redis, tenantId: number) {
    this.disconnectTenantLocal(tenantId);
    if (this.subRedis) {
      const msg: BroadcastMessage = { action: 'disconnect', tenantId };
      await redis.publish(redisKeys.notifyChannel(), JSON.stringify(msg)).catch(() => {});
    }
  }

  async publish(redis: Redis, tenantId: number, userId: number, event: string, data: unknown) {
    const payload: BroadcastMessage = { action: 'event', tenantId, userId, event, data };
    if (this.subRedis) {
      await redis.publish(redisKeys.notifyChannel(), JSON.stringify(payload));
    } else {
      this.deliverLocal(tenantId, userId, event, data);
    }
  }

  async publishBatch(
    redis: Redis,
    items: Array<{ tenantId: number; userId: number; event: string; data: unknown }>
  ) {
    if (items.length === 0) return;
    if (!this.subRedis) {
      for (const item of items) {
        this.deliverLocal(item.tenantId, item.userId, item.event, item.data);
      }
      return;
    }

    const channel = redisKeys.notifyChannel();
    const BATCH_SIZE = 500;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const pipeline = redis.pipeline();
      const slice = items.slice(i, i + BATCH_SIZE);
      for (const item of slice) {
        const payload: BroadcastMessage = {
          action: 'event',
          tenantId: item.tenantId,
          userId: item.userId,
          event: item.event,
          data: item.data,
        };
        pipeline.publish(channel, JSON.stringify(payload));
      }
      await pipeline.exec();
    }
  }

  deliverLocal(tenantId: number, userId: number, event: string, data: unknown) {
    const set = this.clients.get(this.makeKey(tenantId, userId));
    if (!set) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of [...set]) {
      if (client.reply.raw.destroyed || client.reply.raw.writableEnded) {
        this.remove(tenantId, userId, client);
        continue;
      }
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
