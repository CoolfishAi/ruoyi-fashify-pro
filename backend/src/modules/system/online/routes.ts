import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db } from '@/framework/database';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, pageSchema } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import { PLATFORM_TENANT_ID, SUPER_ADMIN_ROLE_CODE } from '@/framework/security/constants';
import { resolveDataScope } from '@/framework/security/data-scope';
import {
  consumeRefreshToken,
  getOnlineSession,
  listOnlineSessions,
  type OnlineSessionInfo,
  parseDurationToSeconds,
  revokeAccessSession,
} from '@/framework/security/session';
import { sseManager } from '@/framework/sse/sse-manager';
import { sysRole } from '@/modules/system/role/schema';
import { sysUserRole } from '@/modules/system/user/schema';

const onlineItemSchema = z.object({
  jti: z.string(),
  userId: z.number(),
  username: z.string(),
  nickname: z.string(),
  tenantId: z.number(),
  deptId: z.number(),
  ip: z.string(),
  userAgent: z.string(),
  loginTime: z.string(),
});

async function filterSessionsByScope(
  sessions: OnlineSessionInfo[],
  authUser: NonNullable<Parameters<typeof resolveDataScope>[0]>,
  redis?: Parameters<typeof resolveDataScope>[1]
): Promise<OnlineSessionInfo[]> {
  const scope = await resolveDataScope(authUser, redis);
  if (scope.kind === 'all') return sessions;
  const deptSet = new Set(scope.deptIds);
  return sessions.filter(
    (s) =>
      s.tenantId === authUser.tenantId &&
      (deptSet.has(s.deptId) || (scope.includeSelfUserId !== null && s.userId === scope.includeSelfUserId))
  );
}

async function isPlatformSuperAdminUser(tenantId: number, userId: number): Promise<boolean> {
  if (tenantId !== PLATFORM_TENANT_ID) return false;
  if (userId === 1) return true;
  const rows = await db
    .select({ id: sysRole.id })
    .from(sysUserRole)
    .innerJoin(sysRole, eq(sysUserRole.roleId, sysRole.id))
    .where(
      and(
        eq(sysUserRole.userId, userId),
        eq(sysUserRole.tenantId, PLATFORM_TENANT_ID),
        eq(sysRole.tenantId, PLATFORM_TENANT_ID),
        eq(sysRole.code, SUPER_ADMIN_ROLE_CODE),
        eq(sysRole.deleted, false),
        eq(sysRole.status, 0)
      )
    )
    .limit(1);
  return rows.length > 0;
}

export const onlineRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('system:online:query')],
      schema: {
        tags: ['在线用户'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          username: z.string().optional(),
        }),
        response: { 200: pageSchema(onlineItemSchema) },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const { pageNo, pageSize, username } = request.query;
      let sessions = await listOnlineSessions(app.redis, authUser.tenantId, authUser.isPlatformAdmin);
      sessions = await filterSessionsByScope(sessions, authUser, app.redis);
      if (username) {
        const lower = username.toLowerCase();
        sessions = sessions.filter((s) => s.username.toLowerCase().includes(lower));
      }
      const start = (pageNo - 1) * pageSize;
      return pageResult(sessions.slice(start, start + pageSize), sessions.length);
    }
  );

  app.delete(
    '/force-logout',
    {
      preHandler: [requirePermission('system:online:delete')],
      schema: {
        tags: ['在线用户'],
        querystring: z.object({ jti: z.string().min(1) }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const target = await getOnlineSession(app.redis, request.query.jti);
      if (!target || (!authUser.isPlatformAdmin && target.tenantId !== authUser.tenantId)) {
        throw new BizError(404, '在线会话不存在或无权操作', 404);
      }
      const scopedSessions = await filterSessionsByScope([target], authUser, app.redis);
      if (scopedSessions.length === 0) {
        throw new BizError(404, '在线会话不存在或无权操作', 404);
      }
      if (!authUser.isPlatformAdmin && (await isPlatformSuperAdminUser(target.tenantId, target.userId))) {
        throw new BizError(403, '仅平台管理员可强退平台超级管理员会话', 403);
      }
      const accessTtl = parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN ?? '2h', 7200);
      await revokeAccessSession(app.redis, target.jti, accessTtl, {
        tenantId: target.tenantId,
        userId: target.userId,
      });
      if (target.refreshJti) {
        await consumeRefreshToken(app.redis, target.refreshJti);
      }
      await sseManager.disconnectUser(app.redis, target.tenantId, target.userId);
      return ok(true);
    }
  );
};
