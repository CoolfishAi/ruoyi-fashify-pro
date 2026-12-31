import bcrypt from 'bcryptjs';
import { and, count, desc, eq, ilike, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId, tLocale } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { exportToExcelBuffer, exportToExcelStream, parseExcelBuffer } from '@/framework/excel';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission } from '@/framework/security/auth';
import { PLATFORM_TENANT_ID, redisKeys, SUPER_ADMIN_ROLE_CODE } from '@/framework/security/constants';
import {
  assertDataScopeWithinCaller,
  buildDataScopeSql,
  collectDeptSubtreeIds,
  loadTenantDepts,
  resolveDataScope,
} from '@/framework/security/data-scope';
import {
  type AuthUserContext,
  invalidateUserPermCache,
  revokeAllUserSessions,
} from '@/framework/security/session';
import {
  buildOtpAuthUri,
  generateTotpSecret,
  sealSecret,
  unsealSecret,
  verifyTotpCode,
} from '@/framework/security/totp';
import {
  extractFileContentPath,
  getStorageDriver,
  signFileContentUrl,
  stripFileContentSignature,
} from '@/framework/storage';
import { infraFile } from '@/modules/infra/file/schema';
import { sysDept } from '@/modules/system/dept/schema';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysPost, sysUserPost } from '@/modules/system/post/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant } from '@/modules/system/tenant/schema';
import { sysUser, sysUserRole } from './schema';

const ALLOWED_AVATAR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const userItemSchema = z.object({
  id: z.number(),
  username: z.string(),
  nickname: z.string(),
  deptId: z.number(),
  deptName: z.string(),
  mobile: z.string(),
  email: z.string(),
  avatar: z.string(),
  status: z.number(),
  remark: z.string(),
  createTime: z.string(),
});

const userDetailSchema = userItemSchema.extend({
  roleIds: z.array(z.number()),
  postIds: z.array(z.number()),
});

async function assertDeptInTenant(tenantId: number, deptId: number) {
  const [dept] = await db
    .select({ id: sysDept.id })
    .from(sysDept)
    .where(and(eq(sysDept.id, deptId), eq(sysDept.tenantId, tenantId), eq(sysDept.deleted, false)));
  if (!dept) {
    throw new BizError(400, '所选部门不存在或不属于当前租户');
  }
}

async function assertDeptInScope(
  authUser: AuthUserContext,
  deptId: number,
  redis: Parameters<typeof resolveDataScope>[1],
  allowedOwnDeptId?: number
) {
  const scope = await resolveDataScope(authUser, redis);
  if (scope.kind === 'all') return;
  if (allowedOwnDeptId !== undefined && deptId === allowedOwnDeptId && scope.includeSelfUserId === authUser.userId) {
    return;
  }
  if (!scope.deptIds.includes(deptId)) {
    throw new BizError(403, '目标部门超出当前数据权限范围', 403);
  }
}

async function isTargetPlatformAdmin(tenantId: number, userId: number): Promise<boolean> {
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

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function assertPlatformAdminRetentionInTx(
  tx: DbTx,
  tenantId: number,
  targetUserId: number,
  options: { nextRoleIds?: number[]; nextStatus?: number; deleting?: boolean }
) {
  if (tenantId !== PLATFORM_TENANT_ID) return;
  await tx
    .select({ id: sysTenant.id })
    .from(sysTenant)
    .where(eq(sysTenant.id, PLATFORM_TENANT_ID))
    .for('update');

  const activeAdmins = await tx
    .selectDistinct({ userId: sysUser.id })
    .from(sysUser)
    .innerJoin(sysUserRole, eq(sysUser.id, sysUserRole.userId))
    .innerJoin(sysRole, eq(sysUserRole.roleId, sysRole.id))
    .where(
      and(
        eq(sysUser.tenantId, PLATFORM_TENANT_ID),
        eq(sysUser.deleted, false),
        eq(sysUser.status, 0),
        eq(sysUserRole.tenantId, PLATFORM_TENANT_ID),
        eq(sysRole.tenantId, PLATFORM_TENANT_ID),
        eq(sysRole.code, SUPER_ADMIN_ROLE_CODE),
        eq(sysRole.deleted, false),
        eq(sysRole.status, 0)
      )
    );
  const activeAdminIds = activeAdmins.map((row) => row.userId);
  const targetIsActiveAdmin = activeAdminIds.includes(targetUserId);

  if (options.nextRoleIds !== undefined) {
    const uniqueRoleIds = [...new Set(options.nextRoleIds)];
    let keepsSuperAdmin = false;
    if (uniqueRoleIds.length > 0) {
      const superRows = await tx
        .select({ id: sysRole.id })
        .from(sysRole)
        .where(
          and(
            inArray(sysRole.id, uniqueRoleIds),
            eq(sysRole.tenantId, PLATFORM_TENANT_ID),
            eq(sysRole.code, SUPER_ADMIN_ROLE_CODE),
            eq(sysRole.deleted, false),
            eq(sysRole.status, 0)
          )
        )
        .limit(1);
      keepsSuperAdmin = superRows.length > 0;
    }
    if (!keepsSuperAdmin) {
      if (targetUserId === 1) {
        throw new BizError(400, '不能移除初始平台管理员的超级管理员角色');
      }
      if (targetIsActiveAdmin && activeAdminIds.length <= 1) {
        throw new BizError(400, '不能移除最后一个平台超级管理员的角色');
      }
    }
  }

  if (options.deleting || (options.nextStatus !== undefined && options.nextStatus !== 0)) {
    if (targetUserId === 1) {
      throw new BizError(400, options.deleting ? '不能删除初始平台管理员' : '不能停用初始平台管理员');
    }
    if (targetIsActiveAdmin && activeAdminIds.length <= 1) {
      throw new BizError(400, options.deleting ? '不能删除最后一个平台超级管理员' : '不能停用最后一个平台超级管理员');
    }
  }
}

async function resolveVerifiedProfileAvatar(
  authUser: AuthUserContext,
  rawAvatar: string,
  currentAvatar: string
): Promise<string> {
  const trimmed = rawAvatar.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const storagePath = extractFileContentPath(trimmed);
  if (!storagePath) {
    throw new BizError(400, '头像地址格式无效');
  }
  const stripped = stripFileContentSignature(trimmed);
  if (stripped === stripFileContentSignature(currentAvatar)) {
    return stripped;
  }
  const [file] = await db
    .select({ folder: infraFile.folder, creator: infraFile.creator, mimeType: infraFile.mimeType })
    .from(infraFile)
    .where(
      and(
        eq(infraFile.path, storagePath),
        eq(infraFile.tenantId, authUser.tenantId),
        eq(infraFile.deleted, false)
      )
    )
    .limit(1);
  if (!file || !ALLOWED_AVATAR_MIMES.has(file.mimeType.toLowerCase())) {
    throw new BizError(403, '无权使用该文件作为头像', 403);
  }
  const canBrowseTenantFiles =
    authUser.isPlatformAdmin ||
    authUser.permissions.includes('*:*:*') ||
    authUser.permissions.includes('infra:file:query');
  const isOwnAvatarUpload = file.folder === 'avatar' && file.creator === authUser.username;
  if (!canBrowseTenantFiles && !isOwnAvatarUpload) {
    throw new BizError(403, '无权使用该文件作为头像', 403);
  }
  return stripped;
}

async function assertRolesInTenant(tenantId: number, roleIds: number[], authUser: AuthUserContext) {
  if (roleIds.length === 0) return;
  const uniqueIds = [...new Set(roleIds)];
  const rows = await db
    .select({
      id: sysRole.id,
      code: sysRole.code,
      dataScope: sysRole.dataScope,
      dataScopeDeptIds: sysRole.dataScopeDeptIds,
    })
    .from(sysRole)
    .where(and(inArray(sysRole.id, uniqueIds), eq(sysRole.tenantId, tenantId), eq(sysRole.deleted, false)));
  if (rows.length !== uniqueIds.length) {
    throw new BizError(400, '包含无效或跨租户的角色');
  }
  if (!authUser.isPlatformAdmin && rows.some((r) => r.code === SUPER_ADMIN_ROLE_CODE)) {
    throw new BizError(403, '仅平台管理员可分配超级管理员角色', 403);
  }
  if (!authUser.isPlatformAdmin) {
    for (const r of rows) {
      await assertDataScopeWithinCaller(authUser, r.dataScope, r.dataScopeDeptIds ?? []);
    }
    if (!authUser.permissions.includes('*:*:*')) {
      const callerPerms = new Set(authUser.permissions);
      const roleMenuRows = await db
        .select({ permission: sysMenu.permission })
        .from(sysRoleMenu)
        .innerJoin(sysMenu, eq(sysRoleMenu.menuId, sysMenu.id))
        .where(
          and(
            inArray(sysRoleMenu.roleId, uniqueIds),
            eq(sysRoleMenu.tenantId, tenantId),
            eq(sysMenu.deleted, false),
            eq(sysMenu.status, 0)
          )
        );
      if (roleMenuRows.some((m) => m.permission && !callerPerms.has(m.permission))) {
        throw new BizError(403, '不能分配权限高于自身的角色', 403);
      }
    }
  }
}

async function assertPostsInTenant(tenantId: number, postIds: number[]) {
  if (postIds.length === 0) return;
  const rows = await db
    .select({ id: sysPost.id })
    .from(sysPost)
    .where(and(inArray(sysPost.id, postIds), eq(sysPost.tenantId, tenantId), eq(sysPost.deleted, false)));
  if (rows.length !== new Set(postIds).size) {
    throw new BizError(400, '包含无效或跨租户的岗位');
  }
}

export const userRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('system:user:query')],
      schema: {
        tags: ['用户管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          username: z.string().optional(),
          mobile: z.string().optional(),
          status: z.coerce.number().int().optional(),
          deptId: z.coerce.number().int().optional(),
        }),
        response: {
          200: pageSchema(userItemSchema),
        },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { pageNo, pageSize, username, mobile, status, deptId } = request.query;

      const [scope, cachedDepts] = await Promise.all([
        resolveDataScope(request.authUser!, app.redis),
        loadTenantDepts(tenantId, app.redis),
      ]);
      const scopeSql = buildDataScopeSql(scope, sysUser.deptId, sysUser.id);
      const deptFilter = deptId ? inArray(sysUser.deptId, collectDeptSubtreeIds(cachedDepts, deptId)) : undefined;

      const whereClause = tenantWhere(
        sysUser,
        scopeSql,
        deptFilter,
        username ? ilike(sysUser.username, `%${escapeLike(username)}%`) : undefined,
        mobile ? ilike(sysUser.mobile, `%${escapeLike(mobile)}%`) : undefined,
        status !== undefined ? eq(sysUser.status, status) : undefined
      );

      const [{ total }] = await db.select({ total: count() }).from(sysUser).where(whereClause);
      const rows = await db
        .select({
          id: sysUser.id,
          username: sysUser.username,
          nickname: sysUser.nickname,
          deptId: sysUser.deptId,
          mobile: sysUser.mobile,
          email: sysUser.email,
          avatar: sysUser.avatar,
          status: sysUser.status,
          remark: sysUser.remark,
          createTime: sysUser.createTime,
        })
        .from(sysUser)
        .where(whereClause)
        .orderBy(desc(sysUser.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      const deptMap = new Map(cachedDepts.map((d) => [d.id, d.name]));

      return pageResult(
        rows.map((r) => ({
          ...r,
          avatar: signFileContentUrl(r.avatar, tenantId),
          deptName: deptMap.get(r.deptId) ?? '',
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/get',
    {
      preHandler: [requirePermission('system:user:query')],
      schema: {
        tags: ['用户管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: okSchema(userDetailSchema) },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const scopeSql = buildDataScopeSql(await resolveDataScope(request.authUser!), sysUser.deptId, sysUser.id);
      const [user] = await db
        .select()
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.id, request.query.id), scopeSql));
      if (!user) throw new BizError(404, '用户不存在', 404);

      const [dept] = await db
        .select({ name: sysDept.name })
        .from(sysDept)
        .where(and(eq(sysDept.id, user.deptId), eq(sysDept.tenantId, tenantId)));
      const roleRows = await db
        .select({ roleId: sysUserRole.roleId })
        .from(sysUserRole)
        .where(and(eq(sysUserRole.userId, user.id), eq(sysUserRole.tenantId, tenantId)));
      const postRows = await db
        .select({ postId: sysUserPost.postId })
        .from(sysUserPost)
        .where(and(eq(sysUserPost.userId, user.id), eq(sysUserPost.tenantId, tenantId)));

      return ok({
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        deptId: user.deptId,
        deptName: dept?.name ?? '',
        mobile: user.mobile,
        email: user.email,
        avatar: signFileContentUrl(user.avatar, tenantId),
        status: user.status,
        remark: user.remark,
        createTime: toIso(user.createTime),
        roleIds: roleRows.map((r) => r.roleId),
        postIds: postRows.map((p) => p.postId),
      });
    }
  );

  app.get(
    '/profile',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        response: {
          200: okSchema(
            z.object({
              id: z.number(),
              username: z.string(),
              nickname: z.string(),
              deptId: z.number(),
              deptName: z.string(),
              mobile: z.string(),
              email: z.string(),
              avatar: z.string(),
              totpEnabled: z.boolean(),
              roles: z.array(z.string()),
              createTime: z.string(),
            })
          ),
        },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [user] = await db
        .select()
        .from(sysUser)
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      if (!user) throw new BizError(404, '用户不存在', 404);
      const [dept] = await db
        .select({ name: sysDept.name })
        .from(sysDept)
        .where(and(eq(sysDept.id, user.deptId), eq(sysDept.tenantId, authUser.tenantId)));

      return ok({
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        deptId: user.deptId,
        deptName: dept?.name ?? '',
        mobile: user.mobile,
        email: user.email,
        avatar: signFileContentUrl(user.avatar, authUser.tenantId),
        totpEnabled: user.totpEnabled,
        roles: authUser.roles,
        createTime: toIso(user.createTime),
      });
    }
  );

  app.post(
    '/profile/totp/setup',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        response: {
          200: okSchema(
            z.object({
              secret: z.string(),
              otpauthUrl: z.string(),
            })
          ),
        },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [user] = await db
        .select({ id: sysUser.id, username: sysUser.username, totpEnabled: sysUser.totpEnabled })
        .from(sysUser)
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      if (!user) throw new BizError(404, '用户不存在', 404);
      if (user.totpEnabled) {
        throw new BizError(400, tLocale('已开启双因素认证，请先关闭后再重新配置', 'Two-factor authentication is already enabled'));
      }

      const secret = generateTotpSecret();
      await app.redis.set(redisKeys.totpSetup(authUser.userId), sealSecret(secret), 'EX', 600);
      const otpauthUrl = buildOtpAuthUri({
        issuer: 'RuoYi-Fastify-Pro',
        accountName: `${user.username}@tenant-${authUser.tenantId}`,
        secret,
      });

      return ok({ secret, otpauthUrl });
    }
  );

  app.post(
    '/profile/totp/enable',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        body: z.object({
          code: z.string().trim().regex(/^\d{6}$/, '请输入 6 位数字验证码'),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const sealedTemp = await app.redis.get(redisKeys.totpSetup(authUser.userId));
      if (!sealedTemp) {
        throw new BizError(400, tLocale('双因素配置已过期，请重新生成密钥', '2FA setup expired, please start again'));
      }
      const secret = unsealSecret(sealedTemp);
      const matchedStep = verifyTotpCode(secret, request.body.code);
      if (matchedStep === null) {
        throw new BizError(400, tLocale('验证码错误，请检查验证器时间同步', 'Invalid 2FA verification code'));
      }
      const claimed = await app.redis.set(
        redisKeys.totpUsed(authUser.userId, matchedStep),
        '1',
        'EX',
        90,
        'NX'
      );
      if (!claimed) {
        throw new BizError(400, tLocale('验证码已使用，请等待下一周期', '2FA code already used'));
      }

      await db
        .update(sysUser)
        .set({
          totpEnabled: true,
          totpSecret: sealSecret(secret),
          ...auditUpdateFields(),
        })
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      await app.redis.del(redisKeys.totpSetup(authUser.userId));
      return ok(true);
    }
  );

  app.post(
    '/profile/totp/disable',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        body: z.object({
          password: z.string().min(1),
          code: z.string().trim().regex(/^\d{6}$/, '请输入 6 位数字验证码'),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [user] = await db
        .select({
          id: sysUser.id,
          password: sysUser.password,
          totpEnabled: sysUser.totpEnabled,
          totpSecret: sysUser.totpSecret,
        })
        .from(sysUser)
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      if (!user) throw new BizError(404, '用户不存在', 404);
      if (!user.totpEnabled || !user.totpSecret) {
        throw new BizError(400, tLocale('尚未开启双因素认证', 'Two-factor authentication is not enabled'));
      }
      const pwdValid = await bcrypt.compare(request.body.password, user.password);
      if (!pwdValid) {
        throw new BizError(400, tLocale('登录密码不正确', 'Invalid password'));
      }
      const matchedStep = verifyTotpCode(unsealSecret(user.totpSecret), request.body.code);
      if (matchedStep === null) {
        throw new BizError(400, tLocale('双因素验证码错误', 'Invalid 2FA verification code'));
      }
      const claimed = await app.redis.set(
        redisKeys.totpUsed(authUser.userId, matchedStep),
        '1',
        'EX',
        90,
        'NX'
      );
      if (!claimed) {
        throw new BizError(400, tLocale('双因素验证码已使用，请等待下一周期', '2FA code already used'));
      }

      await db
        .update(sysUser)
        .set({
          totpEnabled: false,
          totpSecret: '',
          ...auditUpdateFields(),
        })
        .where(eq(sysUser.id, user.id));
      return ok(true);
    }
  );

  app.put(
    '/profile',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        body: z.object({
          nickname: z.string().min(1).max(64),
          mobile: z.string().max(32).default(''),
          email: z.string().max(128).default(''),
          avatar: z.string().max(512).optional(),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [currentUser] = await db
        .select({ id: sysUser.id, avatar: sysUser.avatar })
        .from(sysUser)
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)))
        .limit(1);
      if (!currentUser) throw new BizError(404, '用户不存在', 404);

      const nextAvatar =
        request.body.avatar !== undefined
          ? await resolveVerifiedProfileAvatar(authUser, request.body.avatar, currentUser.avatar)
          : undefined;

      await db
        .update(sysUser)
        .set({
          nickname: request.body.nickname,
          mobile: request.body.mobile,
          email: request.body.email,
          ...(nextAvatar !== undefined ? { avatar: nextAvatar } : {}),
          ...auditUpdateFields(),
        })
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      await invalidateUserPermCache(app.redis, authUser.tenantId, authUser.userId);
      return ok(true);
    }
  );

  app.post(
    '/profile/avatar',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        response: { 200: okSchema(z.object({ url: z.string() })) },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const part = await request.file();
      if (!part) throw new BizError(400, '请选择头像图片');
      const mime = part.mimetype.toLowerCase();
      if (!ALLOWED_AVATAR_MIMES.has(mime)) {
        throw new BizError(400, '头像仅支持 PNG/JPEG/WEBP/GIF 图片格式');
      }
      const buffer = await part.toBuffer();
      if (buffer.length > MAX_AVATAR_BYTES) {
        throw new BizError(400, '头像大小不能超过 2MB');
      }

      const driver = getStorageDriver();
      const stored = await driver.save({
        buffer,
        originalName: part.filename || 'avatar.png',
        mimeType: mime,
        folder: 'avatar',
      });

      try {
        await db.transaction(async (tx) => {
          await tx.insert(infraFile).values({
            name: (part.filename || 'avatar.png').slice(0, 255),
            path: stored.path,
            url: stored.url,
            mimeType: mime,
            size: buffer.length,
            storage: stored.storage,
            folder: 'avatar',
            tenantId: authUser.tenantId,
            ...auditCreateFields(),
          });

          await tx
            .update(sysUser)
            .set({ avatar: stored.url, ...auditUpdateFields() })
            .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
        });
      } catch (err) {
        await driver.remove(stored.path).catch(() => {});
        throw err;
      }
      await invalidateUserPermCache(app.redis, authUser.tenantId, authUser.userId);

      return ok({ url: signFileContentUrl(stored.url, authUser.tenantId) });
    }
  );

  app.put(
    '/profile/password',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['个人中心'],
        body: z.object({
          oldPassword: z.string().min(1),
          newPassword: z.string().min(6).max(64),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const authUser = request.authUser!;
      const [user] = await db
        .select()
        .from(sysUser)
        .where(and(eq(sysUser.id, authUser.userId), eq(sysUser.tenantId, authUser.tenantId), eq(sysUser.deleted, false)));
      if (!user) throw new BizError(404, '用户不存在', 404);
      const valid = await bcrypt.compare(request.body.oldPassword, user.password);
      if (!valid) throw new BizError(400, '原密码不正确');
      const passwordHash = await bcrypt.hash(request.body.newPassword, 10);
      await db
        .update(sysUser)
        .set({ password: passwordHash, ...auditUpdateFields() })
        .where(eq(sysUser.id, user.id));
      await revokeAllUserSessions(app.redis, authUser.tenantId, authUser.userId, {
        excludeJti: request.accessJti,
      });
      return ok(true);
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePermission('system:user:create')],
      schema: {
        tags: ['用户管理'],
        body: z.object({
          username: z.string().min(2).max(64),
          password: z.string().min(6).max(64),
          nickname: z.string().min(1).max(64),
          deptId: z.number().int().positive().default(1),
          mobile: z.string().max(32).default(''),
          email: z.string().max(128).default(''),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
          roleIds: z.array(z.number().int().positive()).default([]),
          postIds: z.array(z.number().int().positive()).default([]),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { roleIds, postIds, password, ...body } = request.body;

      const authUser = request.authUser!;
      await assertDeptInTenant(tenantId, body.deptId);
      await assertDeptInScope(authUser, body.deptId, app.redis);
      await assertRolesInTenant(tenantId, roleIds, authUser);
      await assertPostsInTenant(tenantId, postIds);

      const passwordHash = await bcrypt.hash(password, 10);
      const created = await db.transaction(async (tx) => {
        const [tenant] = await tx
          .select({ accountCount: sysTenant.accountCount })
          .from(sysTenant)
          .where(and(eq(sysTenant.id, tenantId), eq(sysTenant.deleted, false)))
          .for('update');
        const [{ total: currentUsers }] = await tx
          .select({ total: count() })
          .from(sysUser)
          .where(tenantWhere(sysUser));
        if (tenant && currentUsers >= tenant.accountCount) {
          throw new BizError(400, `当前租户账号额度已达上限 (${tenant.accountCount})`);
        }

        const [u] = await tx
          .insert(sysUser)
          .values({
            ...body,
            password: passwordHash,
            tenantId,
            ...auditCreateFields(),
          })
          .returning({ id: sysUser.id });

        if (roleIds.length > 0) {
          await tx
            .insert(sysUserRole)
            .values([...new Set(roleIds)].map((roleId) => ({ userId: u.id, roleId, tenantId })));
        }
        if (postIds.length > 0) {
          await tx
            .insert(sysUserPost)
            .values([...new Set(postIds)].map((postId) => ({ userId: u.id, postId, tenantId })));
        }
        return u;
      });

      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePermission('system:user:update')],
      schema: {
        tags: ['用户管理'],
        body: z.object({
          id: z.number().int().positive(),
          nickname: z.string().min(1).max(64),
          deptId: z.number().int().positive(),
          mobile: z.string().max(32).default(''),
          email: z.string().max(128).default(''),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
          roleIds: z.array(z.number().int().positive()).optional(),
          postIds: z.array(z.number().int().positive()).optional(),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { id, roleIds, postIds, ...body } = request.body;
      const scopeSql = buildDataScopeSql(await resolveDataScope(request.authUser!), sysUser.deptId, sysUser.id);

      const [existing] = await db
        .select()
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.id, id), scopeSql));
      if (!existing) throw new BizError(404, '用户不存在', 404);
      const authUser = request.authUser!;
      const targetIsAdmin = await isTargetPlatformAdmin(tenantId, existing.id);
      if (targetIsAdmin && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可修改平台超级管理员账号', 403);
      }

      await assertDeptInTenant(tenantId, body.deptId);
      await assertDeptInScope(authUser, body.deptId, app.redis, existing.id === authUser.userId ? existing.deptId : undefined);
      if (roleIds !== undefined) {
        if (!authUser.isPlatformAdmin && id === authUser.userId) {
          throw new BizError(403, '不能修改自身角色权限', 403);
        }
        await assertRolesInTenant(tenantId, roleIds, authUser);
      }
      if (postIds) await assertPostsInTenant(tenantId, postIds);

      await db.transaction(async (tx) => {
        if (tenantId === PLATFORM_TENANT_ID) {
          await assertPlatformAdminRetentionInTx(tx, tenantId, id, {
            nextRoleIds: roleIds,
            nextStatus: body.status,
          });
        }
        await tx
          .update(sysUser)
          .set({ ...body, ...auditUpdateFields() })
          .where(tenantWhere(sysUser, eq(sysUser.id, id)));

        if (roleIds !== undefined) {
          await tx
            .delete(sysUserRole)
            .where(and(eq(sysUserRole.userId, id), eq(sysUserRole.tenantId, tenantId)));
          if (roleIds.length > 0) {
            await tx
              .insert(sysUserRole)
              .values([...new Set(roleIds)].map((roleId) => ({ userId: id, roleId, tenantId })));
          }
        }
        if (postIds !== undefined) {
          await tx
            .delete(sysUserPost)
            .where(and(eq(sysUserPost.userId, id), eq(sysUserPost.tenantId, tenantId)));
          if (postIds.length > 0) {
            await tx
              .insert(sysUserPost)
              .values([...new Set(postIds)].map((postId) => ({ userId: id, postId, tenantId })));
          }
        }
      });

      if (body.status !== 0) {
        await revokeAllUserSessions(app.redis, tenantId, id);
      } else {
        await invalidateUserPermCache(app.redis, tenantId, id);
      }
      return ok(true);
    }
  );

  app.put(
    '/update-status',
    {
      preHandler: [requirePermission('system:user:update')],
      schema: {
        tags: ['用户管理'],
        body: z.object({
          id: z.number().int().positive(),
          status: z.number().int().min(0).max(1),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const targetIsAdmin = await isTargetPlatformAdmin(tenantId, request.body.id);
      if (targetIsAdmin && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可修改平台超级管理员状态', 403);
      }
      const scopeSql = buildDataScopeSql(await resolveDataScope(authUser), sysUser.deptId, sysUser.id);
      const updated = await db.transaction(async (tx) => {
        if (tenantId === PLATFORM_TENANT_ID) {
          await assertPlatformAdminRetentionInTx(tx, tenantId, request.body.id, {
            nextStatus: request.body.status,
          });
        }
        return tx
          .update(sysUser)
          .set({ status: request.body.status, ...auditUpdateFields() })
          .where(tenantWhere(sysUser, eq(sysUser.id, request.body.id), scopeSql))
          .returning({ id: sysUser.id });
      });
      if (updated.length === 0) throw new BizError(404, '用户不存在', 404);
      if (request.body.status !== 0) {
        await revokeAllUserSessions(app.redis, tenantId, request.body.id);
      } else {
        await invalidateUserPermCache(app.redis, tenantId, request.body.id);
      }
      return ok(true);
    }
  );

  app.put(
    '/update-password',
    {
      preHandler: [requirePermission('system:user:update')],
      schema: {
        tags: ['用户管理'],
        body: z.object({
          id: z.number().int().positive(),
          password: z.string().min(6).max(64),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      if ((await isTargetPlatformAdmin(tenantId, request.body.id)) && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可重置平台超级管理员密码', 403);
      }
      const scopeSql = buildDataScopeSql(await resolveDataScope(authUser), sysUser.deptId, sysUser.id);
      const passwordHash = await bcrypt.hash(request.body.password, 10);
      const updated = await db
        .update(sysUser)
        .set({ password: passwordHash, ...auditUpdateFields() })
        .where(tenantWhere(sysUser, eq(sysUser.id, request.body.id), scopeSql))
        .returning({ id: sysUser.id });
      if (updated.length === 0) throw new BizError(404, '用户不存在', 404);
      await revokeAllUserSessions(app.redis, tenantId, request.body.id);
      return ok(true);
    }
  );

  app.put(
    '/assign-role',
    {
      preHandler: [requirePermission('system:user:update')],
      schema: {
        tags: ['用户管理'],
        body: z.object({
          userId: z.number().int().positive(),
          roleIds: z.array(z.number().int().positive()),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const { userId, roleIds } = request.body;
      const targetIsAdmin = await isTargetPlatformAdmin(tenantId, userId);
      if (targetIsAdmin && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可变更平台超级管理员角色', 403);
      }
      if (!authUser.isPlatformAdmin && userId === authUser.userId) {
        throw new BizError(403, '不能修改自身角色权限', 403);
      }
      const scopeSql = buildDataScopeSql(await resolveDataScope(authUser), sysUser.deptId, sysUser.id);
      const [user] = await db
        .select({ id: sysUser.id })
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.id, userId), scopeSql));
      if (!user) throw new BizError(404, '用户不存在', 404);

      await assertRolesInTenant(tenantId, roleIds, authUser);

      await db.transaction(async (tx) => {
        if (tenantId === PLATFORM_TENANT_ID) {
          await assertPlatformAdminRetentionInTx(tx, tenantId, userId, { nextRoleIds: roleIds });
        }
        await tx
          .delete(sysUserRole)
          .where(and(eq(sysUserRole.userId, userId), eq(sysUserRole.tenantId, tenantId)));
        if (roleIds.length > 0) {
          await tx
            .insert(sysUserRole)
            .values([...new Set(roleIds)].map((roleId) => ({ userId, roleId, tenantId })));
        }
      });

      await invalidateUserPermCache(app.redis, tenantId, userId);
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('system:user:delete')],
      schema: {
        tags: ['用户管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const { id } = request.query;
      if (id === 1) throw new BizError(400, '不能删除初始平台管理员');
      if (id === authUser.userId) throw new BizError(400, '不能删除当前登录账号');

      const targetIsAdmin = await isTargetPlatformAdmin(tenantId, id);
      if (targetIsAdmin && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可删除平台超级管理员账号', 403);
      }

      const scopeSql = buildDataScopeSql(await resolveDataScope(request.authUser!), sysUser.deptId, sysUser.id);
      const deleted = await db.transaction(async (tx) => {
        if (tenantId === PLATFORM_TENANT_ID) {
          await assertPlatformAdminRetentionInTx(tx, tenantId, id, { deleting: true });
        }
        return tx
          .update(sysUser)
          .set(softDeleteValues())
          .where(tenantWhere(sysUser, eq(sysUser.id, id), scopeSql))
          .returning({ id: sysUser.id });
      });
      if (deleted.length === 0) throw new BizError(404, '用户不存在', 404);

      await revokeAllUserSessions(app.redis, tenantId, id);
      return ok(true);
    }
  );

  app.get(
    '/export',
    {
      preHandler: [requirePermission('system:user:export')],
      schema: {
        tags: ['用户管理'],
        querystring: z.object({
          username: z.string().optional(),
          status: z.coerce.number().int().optional(),
          deptId: z.coerce.number().int().optional(),
        }),
      },
    },
    async (request, reply) => {
      const tenantId = getCurrentTenantId();
      const { username, status, deptId } = request.query;
      const [scope, cachedDepts] = await Promise.all([
        resolveDataScope(request.authUser!, app.redis),
        loadTenantDepts(tenantId, app.redis),
      ]);
      const scopeSql = buildDataScopeSql(scope, sysUser.deptId, sysUser.id);
      const deptFilter = deptId ? inArray(sysUser.deptId, collectDeptSubtreeIds(cachedDepts, deptId)) : undefined;

      const rows = await db
        .select({
          id: sysUser.id,
          username: sysUser.username,
          nickname: sysUser.nickname,
          mobile: sysUser.mobile,
          email: sysUser.email,
          status: sysUser.status,
          createTime: sysUser.createTime,
        })
        .from(sysUser)
        .where(
          tenantWhere(
            sysUser,
            scopeSql,
            deptFilter,
            username ? ilike(sysUser.username, `%${escapeLike(username)}%`) : undefined,
            status !== undefined ? eq(sysUser.status, status) : undefined
          )
        )
        .orderBy(desc(sysUser.id))
        .limit(5000);

      const stream = exportToExcelStream(
        '用户列表',
        [
          { header: '用户ID', key: 'id', width: 12 },
          { header: '用户名', key: 'username', width: 20 },
          { header: '昵称', key: 'nickname', width: 20 },
          { header: '手机号', key: 'mobile', width: 18 },
          { header: '邮箱', key: 'email', width: 26 },
          { header: '状态', key: 'statusText', width: 12 },
          { header: '创建时间', key: 'createTime', width: 26 },
        ],
        rows.map((r) => ({
          id: r.id,
          username: r.username,
          nickname: r.nickname,
          mobile: r.mobile,
          email: r.email,
          statusText: r.status === 0 ? '正常' : '停用',
          createTime: toIso(r.createTime),
        }))
      );

      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', 'attachment; filename="users.xlsx"');
      return reply.send(stream);
    }
  );

  app.get(
    '/import-template',
    {
      preHandler: [requirePermission('system:user:import')],
      schema: { tags: ['用户管理'] },
    },
    async (_request, reply) => {
      const buffer = await exportToExcelBuffer(
        '用户导入模板',
        [
          { header: '用户名(必填)', key: 'username', width: 20 },
          { header: '昵称(必填)', key: 'nickname', width: 20 },
          { header: '初始密码(必填,6位以上)', key: 'password', width: 24 },
          { header: '手机号', key: 'mobile', width: 18 },
          { header: '邮箱', key: 'email', width: 24 },
        ],
        [{ username: 'demo_user', nickname: '演示成员', password: 'ChangeMe123', mobile: '13800138999', email: 'demo@example.com' }]
      );
      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', 'attachment; filename="user-import-template.xlsx"');
      return reply.send(buffer);
    }
  );

  app.post(
    '/import',
    {
      preHandler: [requirePermission('system:user:import')],
      schema: {
        tags: ['用户管理'],
        response: {
          200: okSchema(
            z.object({
              created: z.number(),
              skipped: z.number(),
              errors: z.array(z.string()),
            })
          ),
        },
      },
    },
    async (request) => {
      const file = await request.file();
      if (!file) throw new BizError(400, '请上传 Excel 文件');
      const buffer = await file.toBuffer();
      const rows = await parseExcelBuffer(buffer, ['username', 'nickname', 'password', 'mobile', 'email']);
      const tenantId = getCurrentTenantId();

      let created = 0;
      let skipped = 0;
      const errors: string[] = [];

      const [tenant] = await db
        .select({ accountCount: sysTenant.accountCount })
        .from(sysTenant)
        .where(and(eq(sysTenant.id, tenantId), eq(sysTenant.deleted, false)));
      const [{ total: initialCount }] = await db
        .select({ total: count() })
        .from(sysUser)
        .where(tenantWhere(sysUser));

      const scope = await resolveDataScope(request.authUser!);
      if (scope.kind === 'filtered' && scope.deptIds.length === 0) {
        throw new BizError(403, '当前账号数据权限范围内无可用部门', 403);
      }
      const [defaultDept] = await db
        .select({ id: sysDept.id })
        .from(sysDept)
        .where(
          tenantWhere(
            sysDept,
            scope.kind === 'filtered' ? inArray(sysDept.id, scope.deptIds) : undefined
          )
        )
        .limit(1);
      if (!defaultDept) {
        throw new BizError(400, '当前租户下无可用部门，请先创建部门后再导入');
      }
      const deptId = defaultDept.id;

      interface ImportCandidate {
        line: number;
        username: string;
        nickname: string;
        password: string;
        mobile: string;
        email: string;
      }

      const preValidated: ImportCandidate[] = [];
      const seenInFile = new Set<string>();

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const line = i + 2;
        if (!row.username || !row.nickname || !row.password || row.password.length < 6) {
          skipped++;
          errors.push(`第 ${line} 行: 用户名、昵称或密码(至少6位)无效`);
          continue;
        }
        if (
          row.username.length > 64 ||
          row.nickname.length > 64 ||
          row.password.length > 64 ||
          (row.mobile && row.mobile.length > 32) ||
          (row.email && row.email.length > 128)
        ) {
          skipped++;
          errors.push(`第 ${line} 行: 字段长度超出数据库限制`);
          continue;
        }
        if (seenInFile.has(row.username)) {
          skipped++;
          errors.push(`第 ${line} 行: 用户名 ${row.username} 在导入文件中重复`);
          continue;
        }
        seenInFile.add(row.username);
        preValidated.push({
          line,
          username: row.username,
          nickname: row.nickname,
          password: row.password,
          mobile: row.mobile ?? '',
          email: row.email ?? '',
        });
      }

      const existingRows =
        preValidated.length > 0
          ? await db
              .select({ username: sysUser.username })
              .from(sysUser)
              .where(
                and(
                  eq(sysUser.tenantId, tenantId),
                  inArray(
                    sysUser.username,
                    preValidated.map((c) => c.username)
                  )
                )
              )
          : [];
      const existingUsernames = new Set(existingRows.map((r) => r.username));

      const quotaHeadroom = tenant ? Math.max(0, tenant.accountCount - initialCount) : preValidated.length;
      const toHash: ImportCandidate[] = [];
      for (const candidate of preValidated) {
        if (existingUsernames.has(candidate.username)) {
          skipped++;
          errors.push(`第 ${candidate.line} 行: 用户名 ${candidate.username} 已存在`);
          continue;
        }
        if (tenant && toHash.length >= quotaHeadroom) {
          skipped++;
          errors.push(`第 ${candidate.line} 行: 已达到租户账号额度上限 (${tenant.accountCount})`);
          continue;
        }
        toHash.push(candidate);
      }

      const hashedCandidates: Array<ImportCandidate & { passwordHash: string }> = [];
      for (const candidate of toHash) {
        const passwordHash = await bcrypt.hash(candidate.password, 10);
        hashedCandidates.push({ ...candidate, passwordHash });
      }

      if (hashedCandidates.length > 0) {
        const auditFields = auditCreateFields();
        await db.transaction(async (tx) => {
          const [lockedTenant] = await tx
            .select({ accountCount: sysTenant.accountCount })
            .from(sysTenant)
            .where(and(eq(sysTenant.id, tenantId), eq(sysTenant.deleted, false)))
            .for('update');
          const [{ total: currentUsers }] = await tx
            .select({ total: count() })
            .from(sysUser)
            .where(tenantWhere(sysUser));
          const concurrentExistingRows = await tx
            .select({ username: sysUser.username })
            .from(sysUser)
            .where(
              and(
                eq(sysUser.tenantId, tenantId),
                inArray(
                  sysUser.username,
                  hashedCandidates.map((c) => c.username)
                )
              )
            );
          const concurrentExisting = new Set(concurrentExistingRows.map((r) => r.username));

          let runningCount = currentUsers;
          const toInsert: Array<typeof sysUser.$inferInsert> = [];
          for (const candidate of hashedCandidates) {
            if (concurrentExisting.has(candidate.username)) {
              skipped++;
              errors.push(`第 ${candidate.line} 行: 用户名 ${candidate.username} 已存在`);
              continue;
            }
            if (lockedTenant && runningCount >= lockedTenant.accountCount) {
              skipped++;
              errors.push(`第 ${candidate.line} 行: 已达到租户账号额度上限 (${lockedTenant.accountCount})`);
              continue;
            }
            toInsert.push({
              username: candidate.username,
              nickname: candidate.nickname,
              password: candidate.passwordHash,
              mobile: candidate.mobile,
              email: candidate.email,
              deptId,
              status: 0,
              tenantId,
              ...auditFields,
            });
            runningCount++;
          }

          const INSERT_BATCH_SIZE = 500;
          for (let i = 0; i < toInsert.length; i += INSERT_BATCH_SIZE) {
            await tx.insert(sysUser).values(toInsert.slice(i, i + INSERT_BATCH_SIZE));
          }
          created = toInsert.length;
        });
      }

      return ok({ created, skipped, errors });
    }
  );
};
