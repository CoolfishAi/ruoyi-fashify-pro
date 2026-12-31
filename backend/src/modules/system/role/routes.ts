import { and, asc, count, desc, eq, ilike, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import { DATA_SCOPE, redisKeys, SUPER_ADMIN_ROLE_CODE } from '@/framework/security/constants';
import { assertDataScopeWithinCaller } from '@/framework/security/data-scope';
import { invalidateByPattern } from '@/framework/security/session';
import { sysDept } from '@/modules/system/dept/schema';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysRole, sysRoleMenu } from './schema';

const roleItemSchema = z.object({
  id: z.number(),
  name: z.string(),
  code: z.string(),
  sort: z.number(),
  status: z.number(),
  dataScope: z.number(),
  dataScopeDeptIds: z.array(z.number()),
  remark: z.string(),
  createTime: z.string(),
});

export const roleRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('system:role:query')],
      schema: {
        tags: ['角色管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          code: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(roleItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, code, status } = request.query;
      const whereClause = tenantWhere(
        sysRole,
        name ? ilike(sysRole.name, `%${escapeLike(name)}%`) : undefined,
        code ? ilike(sysRole.code, `%${escapeLike(code)}%`) : undefined,
        status !== undefined ? eq(sysRole.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysRole).where(whereClause);
      const rows = await db
        .select()
        .from(sysRole)
        .where(whereClause)
        .orderBy(asc(sysRole.sort), desc(sysRole.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          code: r.code,
          sort: r.sort,
          status: r.status,
          dataScope: r.dataScope,
          dataScopeDeptIds: r.dataScopeDeptIds ?? [],
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/simple-list',
    {
      preHandler: [requirePermission('system:role:query')],
      schema: {
        tags: ['角色管理'],
        response: {
          200: okSchema(z.array(z.object({ id: z.number(), name: z.string(), code: z.string() }))),
        },
      },
    },
    async () => {
      const rows = await db
        .select({ id: sysRole.id, name: sysRole.name, code: sysRole.code })
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.status, 0)))
        .orderBy(asc(sysRole.sort), asc(sysRole.id));
      return ok(rows);
    }
  );

  app.get(
    '/get',
    {
      preHandler: [requirePermission('system:role:query')],
      schema: {
        tags: ['角色管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: {
          200: okSchema(roleItemSchema.extend({ menuIds: z.array(z.number()) })),
        },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [role] = await db
        .select()
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.id, request.query.id)));
      if (!role) throw new BizError(404, '角色不存在', 404);

      const menuRows = await db
        .select({ menuId: sysRoleMenu.menuId })
        .from(sysRoleMenu)
        .where(and(eq(sysRoleMenu.roleId, role.id), eq(sysRoleMenu.tenantId, tenantId)));

      return ok({
        id: role.id,
        name: role.name,
        code: role.code,
        sort: role.sort,
        status: role.status,
        dataScope: role.dataScope,
        dataScopeDeptIds: role.dataScopeDeptIds ?? [],
        remark: role.remark,
        createTime: toIso(role.createTime),
        menuIds: menuRows.map((m) => m.menuId),
      });
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePermission('system:role:create')],
      schema: {
        tags: ['角色管理'],
        body: z.object({
          name: z.string().min(1).max(64),
          code: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          status: z.number().int().min(0).max(1).default(0),
          dataScope: z.number().int().min(1).max(5).default(DATA_SCOPE.ALL),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      if (request.body.code === SUPER_ADMIN_ROLE_CODE && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可创建超级管理员角色编码', 403);
      }
      await assertDataScopeWithinCaller(authUser, request.body.dataScope, []);
      const [created] = await db
        .insert(sysRole)
        .values({ ...request.body, tenantId, ...auditCreateFields() })
        .returning({ id: sysRole.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePermission('system:role:update')],
      schema: {
        tags: ['角色管理'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(64),
          code: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          status: z.number().int().min(0).max(1).default(0),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const { id, ...body } = request.body;
      const [existing] = await db
        .select()
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.id, id)));
      if (!existing) throw new BizError(404, '角色不存在', 404);
      if (
        (existing.code === SUPER_ADMIN_ROLE_CODE || body.code === SUPER_ADMIN_ROLE_CODE) &&
        !authUser.isPlatformAdmin
      ) {
        throw new BizError(403, '仅平台管理员可操作超级管理员角色', 403);
      }
      if (existing.code === SUPER_ADMIN_ROLE_CODE && body.code !== SUPER_ADMIN_ROLE_CODE) {
        throw new BizError(400, '不能修改超级管理员角色编码');
      }
      if (existing.code === SUPER_ADMIN_ROLE_CODE && body.status !== 0) {
        throw new BizError(400, '不能停用超级管理员角色');
      }

      await db
        .update(sysRole)
        .set({ ...body, ...auditUpdateFields() })
        .where(tenantWhere(sysRole, eq(sysRole.id, id)));
      await invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId));
      return ok(true);
    }
  );

  app.put(
    '/assign-menu',
    {
      preHandler: [requirePermission('system:role:update')],
      schema: {
        tags: ['角色管理'],
        body: z.object({
          roleId: z.number().int().positive(),
          menuIds: z.array(z.number().int().positive()),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const { roleId, menuIds } = request.body;
      const [role] = await db
        .select()
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.id, roleId)));
      if (!role) throw new BizError(404, '角色不存在', 404);
      if (role.code === SUPER_ADMIN_ROLE_CODE && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可修改超级管理员角色菜单', 403);
      }

      const allowedPackageIds = authUser.allowedMenuIds;
      const deduped = [...new Set(menuIds)];
      if (allowedPackageIds) {
        const pkgSet = new Set(allowedPackageIds);
        const invalid = deduped.find((id) => !pkgSet.has(id));
        if (invalid !== undefined) {
          throw new BizError(403, '包含超出租户套餐范围的菜单权限', 403);
        }
      }

      if (deduped.length > 0) {
        const targetMenus = await db
          .select({ id: sysMenu.id, permission: sysMenu.permission })
          .from(sysMenu)
          .where(and(inArray(sysMenu.id, deduped), eq(sysMenu.deleted, false)));
        if (targetMenus.length !== deduped.length) {
          throw new BizError(400, '包含无效或已删除的菜单 ID');
        }
        if (!authUser.isPlatformAdmin && !authUser.permissions.includes('*:*:*')) {
          const callerPerms = new Set(authUser.permissions);
          const escalated = targetMenus.find((m) => m.permission && !callerPerms.has(m.permission));
          if (escalated) {
            throw new BizError(403, '不能分配超出自身权限范围的菜单权限', 403);
          }
        }
      }

      await db.transaction(async (tx) => {
        await tx
          .delete(sysRoleMenu)
          .where(and(eq(sysRoleMenu.roleId, roleId), eq(sysRoleMenu.tenantId, tenantId)));
        if (deduped.length > 0) {
          await tx
            .insert(sysRoleMenu)
            .values(deduped.map((menuId) => ({ roleId, menuId, tenantId })));
        }
      });

      await invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId));
      return ok(true);
    }
  );

  app.put(
    '/assign-data-scope',
    {
      preHandler: [requirePermission('system:role:update')],
      schema: {
        tags: ['角色管理'],
        body: z.object({
          roleId: z.number().int().positive(),
          dataScope: z.number().int().min(1).max(5),
          dataScopeDeptIds: z.array(z.number().int().positive()).default([]),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const authUser = request.authUser!;
      const { roleId, dataScope, dataScopeDeptIds } = request.body;
      const [role] = await db
        .select()
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.id, roleId)));
      if (!role) throw new BizError(404, '角色不存在', 404);
      if (role.code === SUPER_ADMIN_ROLE_CODE && !authUser.isPlatformAdmin) {
        throw new BizError(403, '仅平台管理员可修改超级管理员角色数据权限', 403);
      }

      const cleanDeptIds = dataScope === DATA_SCOPE.CUSTOM ? [...new Set(dataScopeDeptIds)] : [];
      if (cleanDeptIds.length > 0) {
        const validDepts = await db
          .select({ id: sysDept.id })
          .from(sysDept)
          .where(and(inArray(sysDept.id, cleanDeptIds), eq(sysDept.tenantId, tenantId), eq(sysDept.deleted, false)));
        if (validDepts.length !== cleanDeptIds.length) {
          throw new BizError(400, '自定义数据权限包含无效或跨租户部门');
        }
      }
      await assertDataScopeWithinCaller(authUser, dataScope, cleanDeptIds);

      await db
        .update(sysRole)
        .set({ dataScope, dataScopeDeptIds: cleanDeptIds, ...auditUpdateFields() })
        .where(tenantWhere(sysRole, eq(sysRole.id, roleId)));
      await invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId));
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('system:role:delete')],
      schema: {
        tags: ['角色管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const [role] = await db
        .select()
        .from(sysRole)
        .where(tenantWhere(sysRole, eq(sysRole.id, request.query.id)));
      if (!role) throw new BizError(404, '角色不存在', 404);
      if (role.code === SUPER_ADMIN_ROLE_CODE) throw new BizError(400, '不能删除超级管理员角色');

      await db
        .update(sysRole)
        .set(softDeleteValues())
        .where(tenantWhere(sysRole, eq(sysRole.id, role.id)));
      await invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId));
      return ok(true);
    }
  );
};
