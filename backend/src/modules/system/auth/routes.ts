import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId, tLocale } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import { ok } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, okSchema } from '@/framework/response/schemas';
import { authenticate, type JwtAccessPayload, type JwtRefreshPayload } from '@/framework/security/auth';
import { redisKeys } from '@/framework/security/constants';
import {
  checkLoginLock,
  clearLoginFailure,
  consumeRefreshToken,
  createMathCaptcha,
  getOnlineSession,
  isTokenBlacklisted,
  loadUserAuthContext,
  parseDurationToSeconds,
  recordLoginFailure,
  revokeAccessSession,
  storeRefreshToken,
  storeSession,
  verifyMathCaptcha,
} from '@/framework/security/session';
import { unsealSecret, verifyTotpCode } from '@/framework/security/totp';
import { signFileContentUrl } from '@/framework/storage';
import { sseManager } from '@/framework/sse/sse-manager';
import { buildTree } from '@/framework/utils/tree';
import { infraConfig } from '@/modules/infra/config/schema';
import { infraLoginLog } from '@/modules/infra/log/schema';
import { menuNodeSchema } from '@/modules/system/menu/routes';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant } from '@/modules/system/tenant/schema';
import { sysUser } from '@/modules/system/user/schema';

export const loginResultSchema = z.object({
  userId: z.number(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresTime: z.number(),
});

export async function recordLoginLog(input: {
  tenantId: number;
  userId: number;
  username: string;
  result: number;
  message: string;
  ip: string;
  userAgent: string;
}) {
  try {
    await db.insert(infraLoginLog).values({
      userId: input.userId,
      username: input.username,
      result: input.result,
      message: input.message,
      ip: input.ip.slice(0, 64),
      userAgent: input.userAgent.slice(0, 512),
      tenantId: input.tenantId,
      creator: input.username,
      updater: input.username,
    });
  } catch {
    // non-fatal audit write
  }
}

export async function issueAuthTokensForUser(
  app: FastifyInstance,
  user: { id: number; username: string; nickname: string; tenantId: number; deptId: number },
  meta: { ip: string; userAgent: string; message?: string }
): Promise<z.infer<typeof loginResultSchema>> {
  await loadUserAuthContext(app.redis, user.tenantId, user.id);

  const accessExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN ?? '2h';
  const refreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN ?? '7d';
  const accessTtl = parseDurationToSeconds(accessExpiresIn, 7200);
  const refreshTtl = parseDurationToSeconds(refreshExpiresIn, 7 * 86400);

  const accessJti = randomUUID();
  const refreshJti = randomUUID();

  const accessPayload: JwtAccessPayload = {
    tokenType: 'access',
    jti: accessJti,
    userId: user.id,
    username: user.username,
    tenantId: user.tenantId,
    deptId: user.deptId,
  };
  const refreshPayload: JwtRefreshPayload = {
    tokenType: 'refresh',
    jti: refreshJti,
    userId: user.id,
    tenantId: user.tenantId,
  };

  const accessToken = app.jwt.sign(accessPayload, { expiresIn: accessExpiresIn });
  const refreshToken = app.jwt.refresh.sign(refreshPayload, { expiresIn: refreshExpiresIn });

  await storeSession(
    app.redis,
    {
      jti: accessJti,
      refreshJti,
      userId: user.id,
      username: user.username,
      nickname: user.nickname,
      tenantId: user.tenantId,
      deptId: user.deptId,
      ip: meta.ip,
      userAgent: meta.userAgent,
      loginTime: new Date().toISOString(),
    },
    accessTtl
  );
  await storeRefreshToken(
    app.redis,
    refreshJti,
    { userId: user.id, tenantId: user.tenantId, accessJti },
    refreshTtl
  );
  await recordLoginLog({
    tenantId: user.tenantId,
    userId: user.id,
    username: user.username,
    result: 0,
    message: meta.message ?? '登录成功',
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    userId: user.id,
    accessToken,
    refreshToken,
    expiresTime: Date.now() + accessTtl * 1000,
  };
}

async function isCaptchaEnabled(): Promise<boolean> {
  const [cfg] = await db
    .select({ value: infraConfig.value })
    .from(infraConfig)
    .where(and(eq(infraConfig.key, 'sys.account.captchaEnabled'), eq(infraConfig.deleted, false)));
  return cfg?.value === 'true';
}

function resolveAuthRateLimitMax(): number {
  const isProd = process.env.NODE_ENV === 'production';
  const parsed = Number(process.env.AUTH_RATE_LIMIT_MAX);
  if (Number.isInteger(parsed) && parsed >= 1) return parsed;
  return isProd ? 30 : 2000;
}

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const authRateLimit = { rateLimit: { max: resolveAuthRateLimitMax(), timeWindow: '1 minute' } };

  app.get(
    '/captcha',
    {
      config: authRateLimit,
      schema: {
        tags: ['认证'],
        response: {
          200: okSchema(
            z.object({
              enabled: z.boolean(),
              captchaId: z.string(),
              svg: z.string(),
            })
          ),
        },
      },
    },
    async () => {
      const enabled = await isCaptchaEnabled();
      if (!enabled) {
        return ok({ enabled: false, captchaId: '', svg: '' });
      }
      const { captchaId, svg } = await createMathCaptcha(app.redis);
      return ok({ enabled: true, captchaId, svg });
    }
  );

  app.post(
    '/login',
    {
      config: authRateLimit,
      schema: {
        tags: ['认证'],
        body: z.object({
          username: z.string().min(1),
          password: z.string().min(1),
          captchaId: z.string().optional(),
          captchaCode: z.string().optional(),
          totpCode: z.string().trim().max(16).optional(),
        }),
        response: {
          200: okSchema(loginResultSchema),
        },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { username, password, captchaId, captchaCode, totpCode } = request.body;
      const ip = request.ip;
      const userAgent = String(request.headers['user-agent'] ?? '');

      if (await isCaptchaEnabled()) {
        if (!captchaId || !captchaCode) {
          throw new BizError(1002000005, '请输入验证码');
        }
        const valid = await verifyMathCaptcha(app.redis, captchaId, captchaCode);
        if (!valid) {
          await recordLoginLog({ tenantId, userId: 0, username, result: 1002000005, message: '验证码错误或已过期', ip, userAgent });
          throw new BizError(1002000005, '验证码错误或已过期');
        }
      }

      const lockRemaining = await checkLoginLock(app.redis, tenantId, username);
      if (lockRemaining > 0) {
        await recordLoginLog({ tenantId, userId: 0, username, result: 1002000004, message: '账号登录失败次数过多已锁定', ip, userAgent });
        throw new BizError(1002000004, `密码连续错误过多，请 ${Math.ceil(lockRemaining / 60)} 分钟后再试`);
      }

      const [tenant] = await db
        .select()
        .from(sysTenant)
        .where(and(eq(sysTenant.id, tenantId), eq(sysTenant.deleted, false)));
      if (!tenant) {
        throw new BizError(1002000001, '租户不存在');
      }
      if (tenant.status !== 0) {
        throw new BizError(1002000002, '租户已被停用');
      }
      if (tenant.expireTime.getTime() <= Date.now()) {
        throw new BizError(1002000003, '租户已过期');
      }

      const [user] = await db
        .select()
        .from(sysUser)
        .where(and(eq(sysUser.username, username), eq(sysUser.tenantId, tenantId), eq(sysUser.deleted, false)));

      if (!user || !(await bcrypt.compare(password, user.password))) {
        await recordLoginFailure(app.redis, tenantId, username);
        await recordLoginLog({ tenantId, userId: user?.id ?? 0, username, result: 1002000000, message: '账号或密码错误', ip, userAgent });
        throw new BizError(1002000000, '账号或密码错误');
      }

      if (user.status !== 0) {
        await recordLoginLog({ tenantId, userId: user.id, username, result: 1002000006, message: '账号已被停用', ip, userAgent });
        throw new BizError(1002000006, '该账号已被停用');
      }

      if (user.totpEnabled && user.totpSecret) {
        if (!totpCode) {
          throw new BizError(
            1002000007,
            tLocale('需要双因素验证码', 'Two-factor authentication code required')
          );
        }
        let plainSecret = '';
        try {
          plainSecret = unsealSecret(user.totpSecret);
        } catch {
          await recordLoginLog({
            tenantId,
            userId: user.id,
            username,
            result: 1002000008,
            message: '双因素密钥异常',
            ip,
            userAgent,
          });
          throw new BizError(
            1002000008,
            tLocale('双因素认证配置异常，请联系管理员', 'Two-factor authentication configuration error')
          );
        }
        const matchedStep = verifyTotpCode(plainSecret, totpCode);
        if (matchedStep === null) {
          await recordLoginFailure(app.redis, tenantId, username);
          await recordLoginLog({
            tenantId,
            userId: user.id,
            username,
            result: 1002000008,
            message: '双因素验证码错误',
            ip,
            userAgent,
          });
          throw new BizError(
            1002000008,
            tLocale('双因素验证码错误或已使用', 'Invalid or already used 2FA code')
          );
        }
        const claimed = await app.redis.set(
          redisKeys.totpUsed(user.id, matchedStep),
          '1',
          'EX',
          90,
          'NX'
        );
        if (!claimed) {
          await recordLoginFailure(app.redis, tenantId, username);
          await recordLoginLog({
            tenantId,
            userId: user.id,
            username,
            result: 1002000008,
            message: '双因素验证码已被使用',
            ip,
            userAgent,
          });
          throw new BizError(
            1002000008,
            tLocale('双因素验证码错误或已使用', 'Invalid or already used 2FA code')
          );
        }
      }

      await clearLoginFailure(app.redis, tenantId, username);
      const tokens = await issueAuthTokensForUser(app, user, { ip, userAgent });
      return ok(tokens);
    }
  );

  app.post(
    '/refresh-token',
    {
      config: authRateLimit,
      schema: {
        tags: ['认证'],
        body: z.object({
          refreshToken: z.string().min(1),
        }),
        response: {
          200: okSchema(loginResultSchema),
        },
      },
    },
    async (request) => {
      let decoded: JwtRefreshPayload;
      try {
        decoded = app.jwt.refresh.verify<JwtRefreshPayload>(request.body.refreshToken);
      } catch {
        throw new BizError(401, '刷新令牌无效或已过期', 401);
      }

      if (decoded.tokenType !== 'refresh' || !decoded.jti) {
        throw new BizError(401, '刷新令牌类型无效', 401);
      }

      const stored = await consumeRefreshToken(app.redis, decoded.jti);
      if (!stored || (await isTokenBlacklisted(app.redis, stored.accessJti))) {
        throw new BizError(401, '刷新令牌已失效，请重新登录', 401);
      }

      const authUser = await loadUserAuthContext(app.redis, stored.tenantId, stored.userId);
      if (!authUser) {
        throw new BizError(401, '账号或租户已禁用或过期', 401);
      }

      const accessExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN ?? '2h';
      const refreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN ?? '7d';
      const accessTtl = parseDurationToSeconds(accessExpiresIn, 7200);
      const refreshTtl = parseDurationToSeconds(refreshExpiresIn, 7 * 86400);

      await revokeAccessSession(app.redis, stored.accessJti, accessTtl, {
        tenantId: stored.tenantId,
        userId: stored.userId,
      });

      const newAccessJti = randomUUID();
      const newRefreshJti = randomUUID();

      const accessToken = app.jwt.sign(
        {
          tokenType: 'access',
          jti: newAccessJti,
          userId: authUser.userId,
          username: authUser.username,
          tenantId: authUser.tenantId,
          deptId: authUser.deptId,
        } satisfies JwtAccessPayload,
        { expiresIn: accessExpiresIn }
      );
      const refreshToken = app.jwt.refresh.sign(
        {
          tokenType: 'refresh',
          jti: newRefreshJti,
          userId: authUser.userId,
          tenantId: authUser.tenantId,
        } satisfies JwtRefreshPayload,
        { expiresIn: refreshExpiresIn }
      );

      await storeSession(
        app.redis,
        {
          jti: newAccessJti,
          refreshJti: newRefreshJti,
          userId: authUser.userId,
          username: authUser.username,
          nickname: authUser.nickname,
          tenantId: authUser.tenantId,
          deptId: authUser.deptId,
          ip: request.ip,
          userAgent: String(request.headers['user-agent'] ?? ''),
          loginTime: new Date().toISOString(),
        },
        accessTtl
      );
      await storeRefreshToken(
        app.redis,
        newRefreshJti,
        { userId: authUser.userId, tenantId: authUser.tenantId, accessJti: newAccessJti },
        refreshTtl
      );

      return ok({
        userId: authUser.userId,
        accessToken,
        refreshToken,
        expiresTime: Date.now() + accessTtl * 1000,
      });
    }
  );

  app.get(
    '/get-permission-info',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['认证'],
        response: {
          200: okSchema(
            z.object({
              user: z.object({
                id: z.number(),
                username: z.string(),
                nickname: z.string(),
                avatar: z.string(),
                deptId: z.number(),
                tenantId: z.number(),
                isPlatformAdmin: z.boolean(),
              }),
              roles: z.array(z.string()),
              permissions: z.array(z.string()),
              menus: z.array(menuNodeSchema),
            })
          ),
        },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const allActiveMenus = await db
        .select()
        .from(sysMenu)
        .where(and(eq(sysMenu.deleted, false), eq(sysMenu.status, 0)))
        .orderBy(asc(sysMenu.sort), asc(sysMenu.id));

      let visibleMenuRows = allActiveMenus.filter((m) => m.type !== 3);

      if (!authUser.isPlatformAdmin) {
        const activeRoleIds = authUser.roleScopes.map((r) => r.id);
        let grantedIds = new Set<number>();
        if (activeRoleIds.length > 0) {
          const roleMenuRows = await db
            .select({ menuId: sysRoleMenu.menuId })
            .from(sysRoleMenu)
            .where(and(inArray(sysRoleMenu.roleId, activeRoleIds), eq(sysRoleMenu.tenantId, authUser.tenantId)));
          grantedIds = new Set(roleMenuRows.map((rm) => rm.menuId));
        }

        if (authUser.allowedMenuIds) {
          const pkgSet = new Set(authUser.allowedMenuIds);
          grantedIds = new Set([...grantedIds].filter((id) => pkgSet.has(id)));
        }

        // Include parent directories of granted menus so the navigation tree stays connected
        const byId = new Map(allActiveMenus.map((m) => [m.id, m]));
        const withAncestors = new Set<number>(grantedIds);
        for (const id of grantedIds) {
          let cur = byId.get(id);
          while (cur && cur.parentId !== 0) {
            withAncestors.add(cur.parentId);
            cur = byId.get(cur.parentId);
          }
        }
        visibleMenuRows = visibleMenuRows.filter((m) => withAncestors.has(m.id));
      }

      const menuDtos = visibleMenuRows.map((m) => ({
        id: m.id,
        parentId: m.parentId,
        name: m.name,
        permission: m.permission,
        type: m.type,
        sort: m.sort,
        path: m.path,
        component: m.component,
        icon: m.icon,
        visible: m.visible,
        keepAlive: m.keepAlive,
        status: m.status,
      }));

      return ok({
        user: {
          id: authUser.userId,
          username: authUser.username,
          nickname: authUser.nickname,
          avatar: signFileContentUrl(authUser.avatar, authUser.tenantId),
          deptId: authUser.deptId,
          tenantId: authUser.tenantId,
          isPlatformAdmin: authUser.isPlatformAdmin,
        },
        roles: authUser.roles,
        permissions: authUser.permissions,
        menus: buildTree(menuDtos),
      });
    }
  );

  app.post(
    '/logout',
    {
      schema: {
        tags: ['认证'],
        body: z.object({ refreshToken: z.string().optional() }).nullish(),
        response: {
          200: booleanOkSchema,
        },
      },
    },
    async (request) => {
      const accessTtl = parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN ?? '2h', 7200);
      let logoutTarget: { tenantId: number; userId: number } | null = null;
      try {
        const payload = await request.jwtVerify<JwtAccessPayload>();
        if (payload.tokenType === 'access' && payload.jti) {
          logoutTarget = { tenantId: payload.tenantId, userId: payload.userId };
          const session = await getOnlineSession(app.redis, payload.jti);
          if (session?.refreshJti) {
            await consumeRefreshToken(app.redis, session.refreshJti);
          }
          await revokeAccessSession(app.redis, payload.jti, accessTtl, {
            tenantId: payload.tenantId,
            userId: payload.userId,
          });
        }
      } catch {
        // allow logout even if access token already expired
      }

      const refreshToken = request.body?.refreshToken;
      if (refreshToken) {
        try {
          const decoded = app.jwt.refresh.verify<JwtRefreshPayload>(refreshToken);
          if (decoded.tokenType === 'refresh' && decoded.jti) {
            const stored = await consumeRefreshToken(app.redis, decoded.jti);
            if (stored?.accessJti) {
              logoutTarget ??= { tenantId: stored.tenantId, userId: stored.userId };
              await revokeAccessSession(app.redis, stored.accessJti, accessTtl, {
                tenantId: stored.tenantId,
                userId: stored.userId,
              });
            }
          }
        } catch {
          // ignore expired refresh token
        }
      }

      if (logoutTarget) {
        await sseManager.disconnectUser(app.redis, logoutTarget.tenantId, logoutTarget.userId);
      }

      return ok(true);
    }
  );
};
