import bcrypt from 'bcryptjs';
import { and, asc, count, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type Redis from 'ioredis';
import { z } from 'zod';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  notDeletedWhere,
  softDeleteValues,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { DATA_SCOPE, PLATFORM_TENANT_ID, redisKeys } from '@/framework/security/constants';
import { invalidateTenantDeptCache } from '@/framework/security/data-scope';
import { invalidateByPattern, revokeAllTenantSessions } from '@/framework/security/session';
import { sysDept } from '@/modules/system/dept/schema';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysUser, sysUserRole } from '@/modules/system/user/schema';
import { sysTenant, sysTenantPackage } from './schema';

const DOMAIN_CACHE_TTL_SECONDS = 300;
const DOMAIN_MISS_TTL_SECONDS = 60;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

export function normalizeDomain(raw: string | undefined): string {
  if (!raw) return '';
  let host = raw.trim().toLowerCase();
  if (!host) return '';
  host = host.replace(/^https?:\/\//, '');
  host = host.split('/')[0] ?? '';
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    host = end > 0 ? host.slice(1, end) : host;
  } else {
    host = host.split(':')[0] ?? '';
  }
  return host.trim();
}

export async function resolveTenantIdByDomain(redis: Redis, rawHost: string | undefined): Promise<number | null> {
  const host = normalizeDomain(rawHost);
  if (!host || IPV4_RE.test(host) || host.includes(':')) {
    return null;
  }

  const cacheKey = redisKeys.tenantDomain(host);
  const cached = await redis.get(cacheKey);
  if (cached !== null) {
    const parsed = Number(cached);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }

  const [tenant] = await db
    .select({ id: sysTenant.id })
    .from(sysTenant)
    .where(
      and(
        eq(sysTenant.deleted, false),
        eq(sysTenant.status, 0),
        sql`lower(${sysTenant.domain}) = ${host}`
      )
    )
    .limit(1);

  if (!tenant) {
    await redis.set(cacheKey, '0', 'EX', DOMAIN_MISS_TTL_SECONDS);
    return null;
  }
  await redis.set(cacheKey, String(tenant.id), 'EX', DOMAIN_CACHE_TTL_SECONDS);
  return tenant.id;
}

async function validatePackageMenuIds(menuIds: number[]): Promise<number[]> {
  const deduped = [...new Set(menuIds)];
  if (deduped.length === 0) return [];
  const valid = await db
    .select({ id: sysMenu.id })
    .from(sysMenu)
    .where(and(inArray(sysMenu.id, deduped), eq(sysMenu.deleted, false)));
  if (valid.length !== deduped.length) {
    throw new BizError(400, '租户套餐包含无效或已删除的菜单 ID');
  }
  return deduped;
}

const tenantItemSchema = z.object({
  id: z.number(),
  name: z.string(),
  packageId: z.number(),
  contactName: z.string(),
  contactMobile: z.string(),
  domain: z.string(),
  status: z.number(),
  accountCount: z.number(),
  expireTime: z.string(),
  remark: z.string(),
  createTime: z.string(),
});

const tenantPackageSchema = z.object({
  id: z.number(),
  name: z.string(),
  status: z.number(),
  menuIds: z.array(z.number()),
  remark: z.string(),
  createTime: z.string(),
});

export const tenantRoutes: FastifyPluginAsyncZod = async (app) => {
  // Public endpoint for login tenant selector
  app.get(
    '/simple-list',
    {
      schema: {
        tags: ['租户管理'],
        response: {
          200: okSchema(z.array(z.object({ id: z.number(), name: z.string() }))),
        },
      },
    },
    async () => {
      const rows = await db
        .select({ id: sysTenant.id, name: sysTenant.name })
        .from(sysTenant)
        .where(and(eq(sysTenant.deleted, false), eq(sysTenant.status, 0)))
        .orderBy(asc(sysTenant.id));
      return ok(rows);
    }
  );

  app.get(
    '/get-id-by-name',
    {
      schema: {
        tags: ['租户管理'],
        querystring: z.object({ name: z.string().min(1) }),
        response: { 200: okSchema(z.object({ id: z.number() })) },
      },
    },
    async (request) => {
      const [tenant] = await db
        .select({ id: sysTenant.id })
        .from(sysTenant)
        .where(and(eq(sysTenant.name, request.query.name), eq(sysTenant.deleted, false)));
      if (!tenant) throw new BizError(404, '租户不存在', 404);
      return ok({ id: tenant.id });
    }
  );

  app.get(
    '/get-id-by-domain',
    {
      schema: {
        tags: ['租户管理'],
        querystring: z.object({ domain: z.string().min(1).max(128) }),
        response: { 200: okSchema(z.object({ id: z.number() })) },
      },
    },
    async (request) => {
      const tenantId = await resolveTenantIdByDomain(app.redis, request.query.domain);
      if (!tenantId) throw new BizError(404, '租户不存在', 404);
      return ok({ id: tenantId });
    }
  );

  app.get(
    '/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:query')],
      schema: {
        tags: ['租户管理'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: pageSchema(tenantItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, status } = request.query;
      const whereClause = notDeletedWhere(
        sysTenant,
        name ? ilike(sysTenant.name, `%${escapeLike(name)}%`) : undefined,
        status !== undefined ? eq(sysTenant.status, status) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysTenant).where(whereClause);
      const rows = await db
        .select()
        .from(sysTenant)
        .where(whereClause)
        .orderBy(desc(sysTenant.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          packageId: r.packageId,
          contactName: r.contactName,
          contactMobile: r.contactMobile,
          domain: r.domain,
          status: r.status,
          accountCount: r.accountCount,
          expireTime: toIso(r.expireTime),
          remark: r.remark,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:create')],
      schema: {
        tags: ['租户管理'],
        body: z.object({
          name: z.string().min(1).max(64),
          packageId: z.number().int().positive().default(1),
          contactName: z.string().max(64).default(''),
          contactMobile: z.string().max(32).default(''),
          domain: z.string().max(128).default(''),
          accountCount: z.number().int().min(1).default(100),
          status: z.number().int().min(0).max(1).default(0),
          expireTime: z.string().optional(),
          remark: z.string().max(500).default(''),
          adminUsername: z.string().min(2).max(64).optional(),
          adminPassword: z.string().min(6).max(64).optional(),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const { adminUsername, adminPassword, expireTime, ...body } = request.body;
      if (Boolean(adminUsername) !== Boolean(adminPassword)) {
        throw new BizError(400, '初始管理员用户名与密码必须同时填写或同时留空');
      }
      const [pkg] = await db
        .select()
        .from(sysTenantPackage)
        .where(notDeletedWhere(sysTenantPackage, eq(sysTenantPackage.id, body.packageId)));
      if (!pkg) throw new BizError(400, '所选租户套餐不存在');
      if (pkg.status !== 0) throw new BizError(400, '所选租户套餐已停用');

      const parsedExpire = expireTime ? new Date(expireTime) : new Date('2099-12-31T23:59:59.000Z');
      if (Number.isNaN(parsedExpire.getTime())) throw new BizError(400, '过期时间格式无效');

      const created = await db.transaction(async (tx) => {
        const [tenant] = await tx
          .insert(sysTenant)
          .values({
            ...body,
            domain: normalizeDomain(body.domain),
            expireTime: parsedExpire,
            ...auditCreateFields(),
          })
          .returning({ id: sysTenant.id });

        // Auto-provision root department and default tenant_admin role
        const [rootDept] = await tx
          .insert(sysDept)
          .values({
            parentId: 0,
            name: body.name,
            sort: 1,
            status: 0,
            tenantId: tenant.id,
            ...auditCreateFields(),
          })
          .returning({ id: sysDept.id });

        const [adminRole] = await tx
          .insert(sysRole)
          .values({
            name: '租户管理员',
            code: 'tenant_admin',
            sort: 1,
            status: 0,
            dataScope: DATA_SCOPE.ALL,
            dataScopeDeptIds: [],
            remark: '租户初始管理员角色',
            tenantId: tenant.id,
            ...auditCreateFields(),
          })
          .returning({ id: sysRole.id });

        const uniquePkgMenuIds = [...new Set(pkg.menuIds ?? [])];
        if (uniquePkgMenuIds.length > 0) {
          await tx
            .insert(sysRoleMenu)
            .values(uniquePkgMenuIds.map((menuId) => ({ roleId: adminRole.id, menuId, tenantId: tenant.id })));
        }

        if (adminUsername && adminPassword) {
          const passwordHash = await bcrypt.hash(adminPassword, 10);
          const [adminUser] = await tx
            .insert(sysUser)
            .values({
              username: adminUsername,
              password: passwordHash,
              nickname: `${body.name}管理员`,
              deptId: rootDept.id,
              status: 0,
              tenantId: tenant.id,
              ...auditCreateFields(),
            })
            .returning({ id: sysUser.id });

          await tx
            .insert(sysUserRole)
            .values({ userId: adminUser.id, roleId: adminRole.id, tenantId: tenant.id });
        }

        return tenant;
      });

      await invalidateByPattern(app.redis, redisKeys.tenantDomainPattern());
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:update')],
      schema: {
        tags: ['租户管理'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(64),
          packageId: z.number().int().positive(),
          contactName: z.string().max(64).default(''),
          contactMobile: z.string().max(32).default(''),
          domain: z.string().max(128).default(''),
          accountCount: z.number().int().min(1),
          status: z.number().int().min(0).max(1),
          expireTime: z.string(),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, expireTime, ...body } = request.body;
      if (id === PLATFORM_TENANT_ID && body.status !== 0) {
        throw new BizError(400, '不能停用平台默认租户');
      }
      const parsedExpire = new Date(expireTime);
      if (Number.isNaN(parsedExpire.getTime())) throw new BizError(400, '过期时间格式无效');
      if (id === PLATFORM_TENANT_ID && parsedExpire.getTime() <= Date.now()) {
        throw new BizError(400, '平台默认租户过期时间不能早于当前时间');
      }

      const [pkg] = await db
        .select({ id: sysTenantPackage.id, status: sysTenantPackage.status })
        .from(sysTenantPackage)
        .where(notDeletedWhere(sysTenantPackage, eq(sysTenantPackage.id, body.packageId)));
      if (!pkg) throw new BizError(400, '所选租户套餐不存在');
      if (pkg.status !== 0) throw new BizError(400, '所选租户套餐已停用');

      const updated = await db
        .update(sysTenant)
        .set({ ...body, domain: normalizeDomain(body.domain), expireTime: parsedExpire, ...auditUpdateFields() })
        .where(notDeletedWhere(sysTenant, eq(sysTenant.id, id)))
        .returning({ id: sysTenant.id });
      if (updated.length === 0) throw new BizError(404, '租户不存在', 404);
      await invalidateByPattern(app.redis, redisKeys.tenantDomainPattern());
      if (body.status !== 0 || parsedExpire.getTime() <= Date.now()) {
        await revokeAllTenantSessions(app.redis, id);
      } else {
        await invalidateByPattern(app.redis, redisKeys.permTenantPattern(id));
      }
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:delete')],
      schema: {
        tags: ['租户管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      if (request.query.id === PLATFORM_TENANT_ID) {
        throw new BizError(400, '默认平台租户不可删除');
      }
      const deleted = await db
        .update(sysTenant)
        .set(softDeleteValues())
        .where(notDeletedWhere(sysTenant, eq(sysTenant.id, request.query.id)))
        .returning({ id: sysTenant.id });
      if (deleted.length === 0) throw new BizError(404, '租户不存在', 404);
      await revokeAllTenantSessions(app.redis, request.query.id);
      await invalidateTenantDeptCache(app.redis, request.query.id);
      await invalidateByPattern(app.redis, redisKeys.tenantDomainPattern());
      return ok(true);
    }
  );

  // Tenant package endpoints
  app.get(
    '/package/page',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:query')],
      schema: {
        tags: ['租户套餐'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(10),
          name: z.string().optional(),
        }),
        response: { 200: pageSchema(tenantPackageSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name } = request.query;
      const whereClause = notDeletedWhere(
        sysTenantPackage,
        name ? ilike(sysTenantPackage.name, `%${escapeLike(name)}%`) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(sysTenantPackage).where(whereClause);
      const rows = await db
        .select()
        .from(sysTenantPackage)
        .where(whereClause)
        .orderBy(desc(sysTenantPackage.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      return pageResult(
        rows.map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          menuIds: p.menuIds ?? [],
          remark: p.remark,
          createTime: toIso(p.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/package/simple-list',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:query')],
      schema: {
        tags: ['租户套餐'],
        response: {
          200: okSchema(z.array(z.object({ id: z.number(), name: z.string() }))),
        },
      },
    },
    async () => {
      const rows = await db
        .select({ id: sysTenantPackage.id, name: sysTenantPackage.name })
        .from(sysTenantPackage)
        .where(and(eq(sysTenantPackage.deleted, false), eq(sysTenantPackage.status, 0)))
        .orderBy(asc(sysTenantPackage.id));
      return ok(rows);
    }
  );

  app.post(
    '/package/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:create')],
      schema: {
        tags: ['租户套餐'],
        body: z.object({
          name: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(0),
          menuIds: z.array(z.number().int().positive()).default([]),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const menuIds = await validatePackageMenuIds(request.body.menuIds);
      const [created] = await db
        .insert(sysTenantPackage)
        .values({ ...request.body, menuIds, ...auditCreateFields() })
        .returning({ id: sysTenantPackage.id });
      return ok({ id: created.id });
    }
  );

  app.put(
    '/package/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:update')],
      schema: {
        tags: ['租户套餐'],
        body: z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(64),
          status: z.number().int().min(0).max(1).default(0),
          menuIds: z.array(z.number().int().positive()).default([]),
          remark: z.string().max(500).default(''),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, menuIds: rawMenuIds, ...body } = request.body;
      const menuIds = await validatePackageMenuIds(rawMenuIds);
      const updated = await db
        .update(sysTenantPackage)
        .set({ ...body, menuIds, ...auditUpdateFields() })
        .where(notDeletedWhere(sysTenantPackage, eq(sysTenantPackage.id, id)))
        .returning({ id: sysTenantPackage.id });
      if (updated.length === 0) throw new BizError(404, '租户套餐不存在', 404);
      await invalidateByPattern(app.redis, redisKeys.permAllPattern());
      return ok(true);
    }
  );

  app.delete(
    '/package/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:tenant:delete')],
      schema: {
        tags: ['租户套餐'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      if (request.query.id === 1) throw new BizError(400, '默认标准套餐不可删除');
      const used = await db
        .select({ id: sysTenant.id })
        .from(sysTenant)
        .where(notDeletedWhere(sysTenant, eq(sysTenant.packageId, request.query.id)))
        .limit(1);
      if (used.length > 0) throw new BizError(400, '仍有租户使用该套餐，不能删除');

      const deleted = await db
        .update(sysTenantPackage)
        .set(softDeleteValues())
        .where(notDeletedWhere(sysTenantPackage, eq(sysTenantPackage.id, request.query.id)))
        .returning({ id: sysTenantPackage.id });
      if (deleted.length === 0) throw new BizError(404, '租户套餐不存在', 404);
      return ok(true);
    }
  );
};
