import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, pageSchema } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import {
  consumeRefreshToken,
  listOnlineSessions,
  parseDurationToSeconds,
  revokeAccessSession,
} from '@/framework/security/session';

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
      const sessions = await listOnlineSessions(app.redis, authUser.tenantId, authUser.isPlatformAdmin);
      const target = sessions.find((s) => s.jti === request.query.jti);
      if (!target) {
        throw new BizError(404, '在线会话不存在或无权操作', 404);
      }
      const accessTtl = parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN ?? '2h', 7200);
      await revokeAccessSession(app.redis, target.jti, accessTtl);
      if (target.refreshJti) {
        await consumeRefreshToken(app.redis, target.refreshJti);
      }
      return ok(true);
    }
  );
};
