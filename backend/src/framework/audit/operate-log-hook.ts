import type { FastifyInstance } from 'fastify';
import { db } from '@/framework/database';
import { infraOperateLog } from '@/modules/infra/log/schema';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SENSITIVE_KEYS = new Set([
  'password',
  'oldpassword',
  'newpassword',
  'adminpassword',
  'refreshtoken',
  'accesstoken',
  'token',
  'authorization',
  'cookie',
  'captchacode',
  'secret',
  'totpsecret',
  'totpcode',
  'configjson',
]);

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase());
}

function sanitizePayload(value: unknown, depth = 0, extraRedactedKeys?: Set<string>): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[Truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizePayload(item, depth + 1, extraRedactedKeys));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const lowerKey = key.toLowerCase();
      out[key] =
        isSensitiveKey(key) || extraRedactedKeys?.has(lowerKey)
          ? '***'
          : sanitizePayload(val, depth + 1, extraRedactedKeys);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}...`;
  }
  return value;
}

function sanitizeUrl(rawUrl: string): string {
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return rawUrl.slice(0, 255);
  const pathPart = rawUrl.slice(0, qIndex);
  const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
  for (const key of [...params.keys()]) {
    if (isSensitiveKey(key)) {
      params.set(key, '***');
    }
  }
  const qs = params.toString();
  return (qs ? `${pathPart}?${qs}` : pathPart).slice(0, 255);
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
    // Config mutations may carry hidden secrets (visible: false) in body.value;
    // TOTP endpoints carry short-lived verification codes.
    let extraRedacted: Set<string> | undefined;
    if (url.startsWith('/admin-api/infra/config/')) {
      extraRedacted = new Set(['value']);
    } else if (url.startsWith('/admin-api/system/user/profile/totp/')) {
      extraRedacted = new Set(['code']);
    }
    const resultCode = request.bizErrorCode ?? (reply.statusCode >= 400 ? reply.statusCode : 0);

    try {
      const rawDetail = JSON.stringify({
        query: sanitizePayload(request.query, 0),
        body: sanitizePayload(request.body, 0, extraRedacted),
      });
      const detail =
        rawDetail.length <= 2000
          ? rawDetail
          : JSON.stringify({ truncated: true, preview: rawDetail.slice(0, 1800) });

      await db.insert(infraOperateLog).values({
        userId: authUser?.userId ?? 0,
        username: authUser?.username ?? 'anonymous',
        module: resolveModuleName(url),
        method: request.method,
        url: sanitizeUrl(request.url),
        ip: request.ip.slice(0, 64),
        userAgent: String(request.headers['user-agent'] ?? '').slice(0, 512),
        duration,
        resultCode,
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
