import type { FastifyInstance } from 'fastify';
import { db } from '@/framework/database';
import { infraOperateLog } from '@/modules/infra/log/schema';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SENSITIVE_KEYS = new Set([
  'password',
  'oldPassword',
  'newPassword',
  'adminPassword',
  'refreshToken',
  'accessToken',
  'token',
  'authorization',
  'cookie',
  'captchaCode',
  'secret',
]);

function sanitizePayload(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizePayload(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEYS.has(key) ? '***' : sanitizePayload(val, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}...`;
  }
  return value;
}

function resolveModuleName(url: string): string {
  const parts = url.split('?')[0].split('/').filter(Boolean);
  if (parts.length >= 3 && parts[0] === 'admin-api') {
    return `${parts[1]}/${parts[2]}`;
  }
  return parts[0] ?? 'system';
}

export function registerOperateLogHook(app: FastifyInstance) {
  app.addHook('onRequest', async (request) => {
    request.requestStartTime = Date.now();
  });

  app.addHook('onResponse', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method)) return;
    const url = request.url.split('?')[0];
    if (!url.startsWith('/admin-api/')) return;
    if (url.startsWith('/admin-api/system/auth/login') || url.startsWith('/admin-api/system/auth/refresh-token')) {
      return;
    }

    const duration = request.requestStartTime ? Date.now() - request.requestStartTime : 0;
    const authUser = request.authUser;
    const tenantId = authUser?.tenantId ?? 1;
    const rawDetail = JSON.stringify({
      query: sanitizePayload(request.query),
      body: sanitizePayload(request.body),
    });
    const detail =
      rawDetail.length <= 2000
        ? rawDetail
        : JSON.stringify({ truncated: true, preview: rawDetail.slice(0, 1800) });

    try {
      await db.insert(infraOperateLog).values({
        userId: authUser?.userId ?? 0,
        username: authUser?.username ?? 'anonymous',
        module: resolveModuleName(url),
        method: request.method,
        url: request.url.slice(0, 255),
        ip: request.ip.slice(0, 64),
        userAgent: String(request.headers['user-agent'] ?? '').slice(0, 512),
        duration,
        resultCode: reply.statusCode >= 400 ? reply.statusCode : 0,
        detail,
        tenantId: Number.isFinite(tenantId) && tenantId > 0 ? tenantId : 1,
        creator: authUser?.username ?? 'anonymous',
        updater: authUser?.username ?? 'anonymous',
      });
    } catch (err) {
      request.log.warn({ err }, 'failed to persist operate log');
    }
  });
}
