import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type Redis from 'ioredis';
import { db } from '@/framework/database';
import { sseManager } from '@/framework/sse/sse-manager';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant, sysTenantPackage } from '@/modules/system/tenant/schema';
import { sysUser, sysUserRole } from '@/modules/system/user/schema';
import { PLATFORM_TENANT_ID, redisKeys, SUPER_ADMIN_ROLE_CODE } from './constants';

export interface RoleScopeEntry {
  id: number;
  code: string;
  dataScope: number;
  dataScopeDeptIds: number[];
}

export interface AuthUserContext {
  userId: number;
  username: string;
  nickname: string;
  avatar: string;
  tenantId: number;
  deptId: number;
  isPlatformAdmin: boolean;
  roles: string[];
  roleScopes: RoleScopeEntry[];
  permissions: string[];
  allowedMenuIds: number[] | null;
  tenantExpireAt?: number;
}

export interface OnlineSessionInfo {
  jti: string;
  refreshJti?: string;
  userId: number;
  username: string;
  nickname: string;
  tenantId: number;
  deptId: number;
  ip: string;
  userAgent: string;
  loginTime: string;
}

const PERM_CACHE_TTL_SECONDS = 300;
const LOGIN_FAIL_LIMIT = 5;
const LOGIN_LOCK_SECONDS = 900;

export function parseDurationToSeconds(expr: string, fallbackSeconds: number): number {
  const match = /^(\d+)([smhd])$/.exec(expr.trim());
  if (!match) return fallbackSeconds;
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return amount * (multipliers[unit] ?? 1);
}

export async function loadUserAuthContext(
  redis: Redis,
  tenantId: number,
  userId: number
): Promise<AuthUserContext | null> {
  const cacheKey = redisKeys.permCache(tenantId, userId);
  const cached = await redis.get(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as AuthUserContext;
      if (parsed.tenantExpireAt && parsed.tenantExpireAt <= Date.now()) {
        await redis.del(cacheKey);
        return null;
      }
      return parsed;
    } catch {
      await redis.del(cacheKey);
    }
  }

  const [tenant] = await db
    .select()
    .from(sysTenant)
    .where(and(eq(sysTenant.id, tenantId), eq(sysTenant.deleted, false)));
  if (!tenant || tenant.status !== 0 || tenant.expireTime.getTime() <= Date.now()) {
    return null;
  }

  const [user] = await db
    .select()
    .from(sysUser)
    .where(and(eq(sysUser.id, userId), eq(sysUser.tenantId, tenantId), eq(sysUser.deleted, false)));
  if (!user || user.status !== 0) {
    return null;
  }

  let allowedMenuIds: number[] | null = null;
  if (tenantId !== PLATFORM_TENANT_ID) {
    const [pkg] = await db
      .select()
      .from(sysTenantPackage)
      .where(and(eq(sysTenantPackage.id, tenant.packageId), eq(sysTenantPackage.deleted, false)));
    // Fail closed for non-platform tenants: missing, disabled, or empty package grants zero menus
    allowedMenuIds = pkg && pkg.status === 0 ? pkg.menuIds : [];
  }

  const userRoles = await db
    .select({ roleId: sysUserRole.roleId })
    .from(sysUserRole)
    .where(and(eq(sysUserRole.userId, user.id), eq(sysUserRole.tenantId, tenantId)));

  const roleIds = userRoles.map((r) => r.roleId);
  const roles = roleIds.length
    ? await db
        .select()
        .from(sysRole)
        .where(
          and(
            inArray(sysRole.id, roleIds),
            eq(sysRole.tenantId, tenantId),
            eq(sysRole.deleted, false),
            eq(sysRole.status, 0)
          )
        )
    : [];

  const roleCodes = roles.map((r) => r.code);
  const isPlatformAdmin = tenantId === PLATFORM_TENANT_ID && roleCodes.includes(SUPER_ADMIN_ROLE_CODE);
  const activeRoleIds = roles.map((r) => r.id);

  let permissions: string[] = [];
  if (isPlatformAdmin) {
    permissions = ['*:*:*'];
  } else if (activeRoleIds.length > 0) {
    const roleMenus = await db
      .select({ menuId: sysRoleMenu.menuId })
      .from(sysRoleMenu)
      .where(and(inArray(sysRoleMenu.roleId, activeRoleIds), eq(sysRoleMenu.tenantId, tenantId)));
    let menuIds = [...new Set(roleMenus.map((m) => m.menuId))];
    if (allowedMenuIds) {
      const pkgSet = new Set(allowedMenuIds);
      menuIds = menuIds.filter((id) => pkgSet.has(id));
    }
    if (menuIds.length > 0) {
      const menus = await db
        .select({ permission: sysMenu.permission })
        .from(sysMenu)
        .where(and(inArray(sysMenu.id, menuIds), eq(sysMenu.deleted, false), eq(sysMenu.status, 0)));
      permissions = [...new Set(menus.map((m) => m.permission).filter(Boolean))];
    }
  }

  const ctx: AuthUserContext = {
    userId: user.id,
    username: user.username,
    nickname: user.nickname,
    avatar: user.avatar,
    tenantId: user.tenantId,
    deptId: user.deptId,
    isPlatformAdmin,
    roles: roleCodes,
    roleScopes: roles.map((r) => ({
      id: r.id,
      code: r.code,
      dataScope: r.dataScope,
      dataScopeDeptIds: r.dataScopeDeptIds ?? [],
    })),
    permissions,
    allowedMenuIds,
    tenantExpireAt: tenant.expireTime.getTime(),
  };

  await redis.set(cacheKey, JSON.stringify(ctx), 'EX', PERM_CACHE_TTL_SECONDS);
  return ctx;
}

export async function invalidateUserPermCache(redis: Redis, tenantId: number, userId: number) {
  await redis.del(redisKeys.permCache(tenantId, userId));
}

export async function invalidateByPattern(redis: Redis, pattern: string) {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = nextCursor;
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } while (cursor !== '0');
}

export async function getOnlineSession(redis: Redis, jti: string): Promise<OnlineSessionInfo | null> {
  const raw = await redis.get(redisKeys.session(jti));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as OnlineSessionInfo;
  } catch {
    return null;
  }
}

export async function storeSession(redis: Redis, session: OnlineSessionInfo, ttlSeconds: number) {
  const safeTtl = Math.max(ttlSeconds, 60);
  const userSessionsKey = redisKeys.userSessions(session.tenantId, session.userId);
  const tenantUsersKey = redisKeys.tenantUsers(session.tenantId);
  const pipeline = redis.pipeline();
  pipeline.set(redisKeys.session(session.jti), JSON.stringify(session), 'EX', ttlSeconds);
  pipeline.sadd(userSessionsKey, session.jti);
  pipeline.expire(userSessionsKey, safeTtl);
  pipeline.sadd(tenantUsersKey, String(session.userId));
  await pipeline.exec();
}

export async function revokeAccessSession(
  redis: Redis,
  jti: string,
  ttlSeconds: number,
  owner?: { tenantId: number; userId: number }
) {
  const pipeline = redis.pipeline();
  pipeline.del(redisKeys.session(jti));
  pipeline.set(redisKeys.blacklist(jti), '1', 'EX', Math.max(ttlSeconds, 60));
  if (owner) {
    pipeline.srem(redisKeys.userSessions(owner.tenantId, owner.userId), jti);
  }
  await pipeline.exec();
}

async function revokeIndexedUserTokens(
  redis: Redis,
  tenantId: number,
  userId: number,
  accessTtl: number,
  options?: { excludeJti?: string; removeFromTenantSet?: boolean }
): Promise<number> {
  const userSessionsKey = redisKeys.userSessions(tenantId, userId);
  const userRefreshKey = redisKeys.userRefreshTokens(tenantId, userId);
  const [sessionJtis, refreshJtis] = await Promise.all([
    redis.smembers(userSessionsKey),
    redis.smembers(userRefreshKey),
  ]);

  const [sessionRaws, refreshRaws] = await Promise.all([
    sessionJtis.length > 0 ? redis.mget(...sessionJtis.map((jti) => redisKeys.session(jti))) : Promise.resolve([]),
    refreshJtis.length > 0 ? redis.mget(...refreshJtis.map((jti) => redisKeys.refresh(jti))) : Promise.resolve([]),
  ]);

  const excludeJti = options?.excludeJti;
  const accessJtisToRevoke = new Set<string>();
  const staleSessionJtis: string[] = [];
  const refreshJtisToDelete = new Set<string>();
  const staleRefreshJtis: string[] = [];
  const excludedRefreshJtis = new Set<string>();

  for (let i = 0; i < sessionJtis.length; i++) {
    const jti = sessionJtis[i];
    const raw = sessionRaws[i];
    let parsed: OnlineSessionInfo | null = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw) as OnlineSessionInfo;
      } catch {
        parsed = null;
      }
    }

    if (excludeJti && jti === excludeJti) {
      if (parsed?.refreshJti) excludedRefreshJtis.add(parsed.refreshJti);
      continue;
    }

    if (!raw) {
      staleSessionJtis.push(jti);
      accessJtisToRevoke.add(jti);
      continue;
    }

    accessJtisToRevoke.add(jti);
    if (parsed?.refreshJti) {
      refreshJtisToDelete.add(parsed.refreshJti);
    }
  }

  for (let i = 0; i < refreshJtis.length; i++) {
    const rjti = refreshJtis[i];
    const raw = refreshRaws[i];
    if (!raw) {
      staleRefreshJtis.push(rjti);
      continue;
    }
    let meta: { userId: number; tenantId: number; accessJti: string } | null = null;
    try {
      meta = JSON.parse(raw) as { userId: number; tenantId: number; accessJti: string };
    } catch {
      meta = null;
    }
    if (excludeJti && (excludedRefreshJtis.has(rjti) || meta?.accessJti === excludeJti)) {
      continue;
    }
    refreshJtisToDelete.add(rjti);
    if (meta?.accessJti && meta.accessJti !== excludeJti) {
      accessJtisToRevoke.add(meta.accessJti);
    }
  }

  const pipeline = redis.pipeline();
  const blacklistTtl = Math.max(accessTtl, 60);
  for (const jti of accessJtisToRevoke) {
    pipeline.del(redisKeys.session(jti));
    pipeline.set(redisKeys.blacklist(jti), '1', 'EX', blacklistTtl);
  }
  for (const rjti of refreshJtisToDelete) {
    pipeline.del(redisKeys.refresh(rjti));
  }

  if (!excludeJti) {
    pipeline.del(userSessionsKey);
    pipeline.del(userRefreshKey);
    if (options?.removeFromTenantSet !== false) {
      pipeline.srem(redisKeys.tenantUsers(tenantId), String(userId));
    }
  } else {
    const removeSessions = [...accessJtisToRevoke, ...staleSessionJtis];
    if (removeSessions.length > 0) {
      pipeline.srem(userSessionsKey, ...removeSessions);
    }
    const removeRefreshes = [...refreshJtisToDelete, ...staleRefreshJtis];
    if (removeRefreshes.length > 0) {
      pipeline.srem(userRefreshKey, ...removeRefreshes);
    }
  }

  pipeline.del(redisKeys.permCache(tenantId, userId));
  await pipeline.exec();

  return accessJtisToRevoke.size + refreshJtisToDelete.size;
}

export async function revokeAllUserSessions(
  redis: Redis,
  tenantId: number,
  userId: number,
  options?: { excludeJti?: string }
): Promise<number> {
  const accessTtl = parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN ?? '2h', 7200);
  const revoked = await revokeIndexedUserTokens(redis, tenantId, userId, accessTtl, {
    excludeJti: options?.excludeJti,
    removeFromTenantSet: !options?.excludeJti,
  });
  if (!options?.excludeJti) {
    await sseManager.disconnectUser(redis, tenantId, userId);
  }
  return revoked;
}

export async function revokeAllTenantSessions(redis: Redis, tenantId: number): Promise<number> {
  const accessTtl = parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN ?? '2h', 7200);
  const tenantUsersKey = redisKeys.tenantUsers(tenantId);
  const memberIds = await redis.smembers(tenantUsersKey);
  const userIds = memberIds.map((v) => Number(v)).filter((id) => Number.isInteger(id) && id > 0);

  let revoked = 0;
  const BATCH_SIZE = 50;
  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batch = userIds.slice(i, i + BATCH_SIZE);
    const counts = await Promise.all(
      batch.map((uid) =>
        revokeIndexedUserTokens(redis, tenantId, uid, accessTtl, { removeFromTenantSet: false })
      )
    );
    for (const c of counts) revoked += c;
  }

  await redis.del(tenantUsersKey);
  await invalidateByPattern(redis, redisKeys.permTenantPattern(tenantId));
  await sseManager.disconnectTenant(redis, tenantId);
  return revoked;
}

export async function isTokenBlacklisted(redis: Redis, jti: string): Promise<boolean> {
  const val = await redis.get(redisKeys.blacklist(jti));
  return val !== null;
}

export async function storeRefreshToken(
  redis: Redis,
  refreshJti: string,
  meta: { userId: number; tenantId: number; accessJti: string },
  ttlSeconds: number
) {
  const safeTtl = Math.max(ttlSeconds, 60);
  const userRefreshKey = redisKeys.userRefreshTokens(meta.tenantId, meta.userId);
  const tenantUsersKey = redisKeys.tenantUsers(meta.tenantId);
  const pipeline = redis.pipeline();
  pipeline.set(redisKeys.refresh(refreshJti), JSON.stringify(meta), 'EX', ttlSeconds);
  pipeline.sadd(userRefreshKey, refreshJti);
  pipeline.expire(userRefreshKey, safeTtl);
  pipeline.sadd(tenantUsersKey, String(meta.userId));
  await pipeline.exec();
}

export async function consumeRefreshToken(
  redis: Redis,
  refreshJti: string
): Promise<{ userId: number; tenantId: number; accessJti: string } | null> {
  const key = redisKeys.refresh(refreshJti);
  const raw = await redis.getdel(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { userId: number; tenantId: number; accessJti: string };
    await redis.srem(redisKeys.userRefreshTokens(parsed.tenantId, parsed.userId), refreshJti);
    return parsed;
  } catch {
    return null;
  }
}

export async function listOnlineSessions(
  redis: Redis,
  tenantId: number,
  isPlatformAdmin: boolean
): Promise<OnlineSessionInfo[]> {
  if (!isPlatformAdmin) {
    const memberIds = await redis.smembers(redisKeys.tenantUsers(tenantId));
    const userIds = memberIds.map((v) => Number(v)).filter((id) => Number.isInteger(id) && id > 0);
    if (userIds.length === 0) return [];

    const setPipe = redis.pipeline();
    for (const uid of userIds) {
      setPipe.smembers(redisKeys.userSessions(tenantId, uid));
    }
    const setResults = await setPipe.exec();
    const entries: Array<{ userId: number; jti: string }> = [];
    for (let i = 0; i < userIds.length; i++) {
      const tuple = setResults?.[i];
      const members = Array.isArray(tuple?.[1]) ? (tuple[1] as string[]) : [];
      for (const jti of members) {
        entries.push({ userId: userIds[i], jti });
      }
    }
    if (entries.length === 0) return [];

    const values = await redis.mget(...entries.map((e) => redisKeys.session(e.jti)));
    const sessions: OnlineSessionInfo[] = [];
    const staleByUser = new Map<number, string[]>();

    for (let i = 0; i < entries.length; i++) {
      const raw = values[i];
      if (!raw) {
        const list = staleByUser.get(entries[i].userId) ?? [];
        list.push(entries[i].jti);
        staleByUser.set(entries[i].userId, list);
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as OnlineSessionInfo;
        if (parsed.tenantId === tenantId) {
          sessions.push(parsed);
        }
      } catch {
        // ignore malformed entry
      }
    }

    if (staleByUser.size > 0) {
      const prunePipe = redis.pipeline();
      for (const [uid, staleJtis] of staleByUser) {
        prunePipe.srem(redisKeys.userSessions(tenantId, uid), ...staleJtis);
      }
      await prunePipe.exec();
    }

    return sessions.sort((a, b) => b.loginTime.localeCompare(a.loginTime));
  }

  const sessions: OnlineSessionInfo[] = [];
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', redisKeys.sessionPattern(), 'COUNT', 100);
    cursor = nextCursor;
    if (keys.length === 0) continue;
    const values = await redis.mget(...keys);
    for (const raw of values) {
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as OnlineSessionInfo;
        sessions.push(parsed);
      } catch {
        // ignore malformed entry
      }
    }
  } while (cursor !== '0');
  return sessions.sort((a, b) => b.loginTime.localeCompare(a.loginTime));
}

export async function checkLoginLock(redis: Redis, tenantId: number, username: string): Promise<number> {
  const key = redisKeys.loginFail(tenantId, username);
  const count = Number((await redis.get(key)) ?? 0);
  if (count >= LOGIN_FAIL_LIMIT) {
    const ttl = await redis.ttl(key);
    return ttl > 0 ? ttl : LOGIN_LOCK_SECONDS;
  }
  return 0;
}

export async function recordLoginFailure(redis: Redis, tenantId: number, username: string): Promise<number> {
  const key = redisKeys.loginFail(tenantId, username);
  const count = await redis.incr(key);
  const ttl = await redis.ttl(key);
  if (ttl < 0) {
    await redis.expire(key, LOGIN_LOCK_SECONDS);
  }
  return count;
}

export async function clearLoginFailure(redis: Redis, tenantId: number, username: string) {
  await redis.del(redisKeys.loginFail(tenantId, username));
}

export async function createMathCaptcha(redis: Redis): Promise<{ captchaId: string; svg: string }> {
  const a = randomInt(1, 20);
  const b = randomInt(1, 15);
  const answer = String(a + b);
  const captchaId = randomUUID();
  await redis.set(redisKeys.captcha(captchaId), answer, 'EX', 120);

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="38" viewBox="0 0 120 38">',
    '<rect width="120" height="38" rx="4" fill="#f1f5f9"/>',
    `<line x1="8" y1="${randomInt(6, 32)}" x2="112" y2="${randomInt(6, 32)}" stroke="#cbd5e1" stroke-width="1.5"/>`,
    `<line x1="12" y1="${randomInt(6, 32)}" x2="108" y2="${randomInt(6, 32)}" stroke="#94a3b8" stroke-width="1"/>`,
    `<text x="16" y="25" font-family="monospace" font-size="18" font-weight="bold" fill="#0f172a">${a} + ${b} = ?</text>`,
    '</svg>',
  ].join('');
  return { captchaId, svg };
}

export async function verifyMathCaptcha(redis: Redis, captchaId: string, code: string): Promise<boolean> {
  const key = redisKeys.captcha(captchaId);
  const expected = await redis.getdel(key);
  return expected !== null && expected.trim() === code.trim();
}
