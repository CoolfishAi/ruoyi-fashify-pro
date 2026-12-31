import type { FastifyReply, FastifyRequest } from 'fastify';
import { requestContext, tLocale } from '@/framework/context/request-context';
import { BizError } from '@/framework/response/error-handler';
import {
  type AuthUserContext,
  isTokenBlacklisted,
  loadUserAuthContext,
} from './session';

export interface JwtAccessPayload {
  tokenType: 'access';
  jti: string;
  userId: number;
  username: string;
  tenantId: number;
  deptId: number;
}

export interface JwtRefreshPayload {
  tokenType: 'refresh';
  jti: string;
  userId: number;
  tenantId: number;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtAccessPayload | JwtRefreshPayload;
    user: JwtAccessPayload;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUserContext;
    accessJti?: string;
    requestStartTime?: number;
    bizErrorCode?: number;
  }
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  let payload: JwtAccessPayload;
  try {
    payload = await request.jwtVerify<JwtAccessPayload>();
  } catch {
    throw new BizError(401, tLocale('未登录或登录已过期', 'Unauthorized or session expired'), 401);
  }

  if (payload.tokenType !== 'access' || !payload.jti) {
    throw new BizError(401, tLocale('无效的访问令牌', 'Invalid access token'), 401);
  }

  if (await isTokenBlacklisted(request.server.redis, payload.jti)) {
    throw new BizError(401, tLocale('登录状态已失效，请重新登录', 'Session revoked, please sign in again'), 401);
  }

  const authUser = await loadUserAuthContext(request.server.redis, payload.tenantId, payload.userId);
  if (!authUser) {
    throw new BizError(401, tLocale('账号或租户已禁用或过期', 'Account or tenant disabled or expired'), 401);
  }

  request.authUser = authUser;
  request.accessJti = payload.jti;

  const store = requestContext.getStore();
  if (store) {
    store.tenantId = authUser.tenantId;
    store.userId = authUser.userId;
    store.username = authUser.username;
    store.deptId = authUser.deptId;
    store.isPlatformAdmin = authUser.isPlatformAdmin;
  }
}

export function requirePermission(permission: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    const authUser = request.authUser;
    if (!authUser) {
      throw new BizError(401, tLocale('未登录或登录已过期', 'Unauthorized or session expired'), 401);
    }
    if (
      authUser.isPlatformAdmin ||
      authUser.permissions.includes('*:*:*') ||
      authUser.permissions.includes(permission)
    ) {
      return;
    }
    throw new BizError(403, tLocale(`缺少权限: ${permission}`, `Missing permission: ${permission}`), 403);
  };
}

export function requirePlatformAdmin() {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (!request.authUser?.isPlatformAdmin) {
      throw new BizError(403, tLocale('仅平台管理员可执行该操作', 'Platform administrator privileges required'), 403);
    }
  };
}
