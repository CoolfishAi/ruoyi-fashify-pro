import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '@/app';
import { db } from '@/framework/database';
import { sysDept } from '@/modules/system/dept/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant } from '@/modules/system/tenant/schema';
import { sysUser, sysUserRole } from '@/modules/system/user/schema';

describe('RBAC, Data Scope, Multi-Tenancy Isolation & Soft Delete', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let createdTenantId = 0;
  let tenantAdminToken = '';
  let selfUserId = 0;
  let selfRoleId = 0;
  let selfUserToken = '';
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    app = await buildApp();
    await app.ready();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'admin123' },
    });
    adminToken = loginRes.json().data.accessToken;
  });

  afterAll(async () => {
    // Cleanup test fixtures cleanly
    if (selfUserId) {
      await db.delete(sysUserRole).where(eq(sysUserRole.userId, selfUserId));
      await db.delete(sysUser).where(eq(sysUser.id, selfUserId));
    }
    if (selfRoleId) {
      await db.delete(sysRoleMenu).where(eq(sysRoleMenu.roleId, selfRoleId));
      await db.delete(sysRole).where(eq(sysRole.id, selfRoleId));
    }
    if (createdTenantId) {
      await db.delete(sysUserRole).where(eq(sysUserRole.tenantId, createdTenantId));
      await db.delete(sysRoleMenu).where(eq(sysRoleMenu.tenantId, createdTenantId));
      await db.delete(sysUser).where(eq(sysUser.tenantId, createdTenantId));
      await db.delete(sysRole).where(eq(sysRole.tenantId, createdTenantId));
      await db.delete(sysDept).where(eq(sysDept.tenantId, createdTenantId));
      await db.delete(sysTenant).where(eq(sysTenant.id, createdTenantId));
    }
    await app.close();
  });

  it('creates a new tenant with its own admin username (composite tenant_id + username unique)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/admin-api/system/tenant/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        name: `TestTenant_${suffix}`,
        packageId: 1,
        accountCount: 10,
        status: 0,
        expireTime: '2099-01-01T00:00:00.000Z',
        adminUsername: 'admin',
        adminPassword: 'Password123',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    createdTenantId = res.json().data.id;
    expect(createdTenantId).toBeGreaterThan(1);

    const tLogin = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': String(createdTenantId) },
      payload: { username: 'admin', password: 'Password123' },
    });
    expect(tLogin.statusCode).toBe(200);
    expect(tLogin.json().code).toBe(0);
    tenantAdminToken = tLogin.json().data.accessToken;
  });

  it('blocks non-platform tenant from creating super_admin role or reading platform tenants', async () => {
    const escalateRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/role/create',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
      payload: { name: 'Fake Super', code: 'super_admin', sort: 1, status: 0, dataScope: 1 },
    });
    expect(escalateRes.statusCode).toBe(403);

    const tenantListRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/tenant/page',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
    });
    expect(tenantListRes.statusCode).toBe(403);

    // Tenant admin cannot see platform tenant users
    const usersRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=20',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
    });
    expect(usersRes.statusCode).toBe(200);
    expect(usersRes.json().data.total).toBe(1);

    // Tenant admin cannot mutate global dicts or introspect platform DB/server
    const dictMutate = await app.inject({
      method: 'POST',
      url: '/admin-api/system/dict/refresh-cache',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
    });
    expect(dictMutate.statusCode).toBe(403);

    const codegenRes = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/codegen/tables',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
    });
    expect(codegenRes.statusCode).toBe(403);

    const serverRes = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/monitor/server',
      headers: { Authorization: `Bearer ${tenantAdminToken}`, 'tenant-id': String(createdTenantId) },
    });
    expect(serverRes.statusCode).toBe(403);
  });

  it('returns 409 on duplicate unique key instead of 500', async () => {
    const dupRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/user/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        username: 'admin',
        password: 'Password123',
        nickname: 'Duplicate Admin',
        deptId: 1,
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().code).toBe(409);
  });

  it('enforces SELF data scope and menu filtering for limited roles', async () => {
    const roleRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/role/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: `SelfRole_${suffix}`, code: `self_${suffix}`, sort: 9, status: 0, dataScope: 5 },
    });
    selfRoleId = roleRes.json().data.id;

    // Grant only user query menu (id 10)
    const assignMenu = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-menu',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: selfRoleId, menuIds: [1, 10] },
    });
    expect(assignMenu.statusCode).toBe(200);

    const userRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/user/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        username: `selfuser_${suffix}`,
        password: 'Password123',
        nickname: 'Self Only User',
        deptId: 2,
        roleIds: [selfRoleId],
      },
    });
    expect(userRes.statusCode).toBe(200);
    selfUserId = userRes.json().data.id;

    const uLogin = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: `selfuser_${suffix}`, password: 'Password123' },
    });
    selfUserToken = uLogin.json().data.accessToken;

    // SELF scope user only sees themselves in /user/page and cannot fetch admin via /user/get
    const listRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=20',
      headers: { Authorization: `Bearer ${selfUserToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json().data.list;
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(selfUserId);

    const getOtherRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/get?id=1',
      headers: { Authorization: `Bearer ${selfUserToken}` },
    });
    expect(getOtherRes.statusCode).toBe(404);

    // Filtered /get-permission-info only returns System -> User menu
    const permRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/auth/get-permission-info',
      headers: { Authorization: `Bearer ${selfUserToken}` },
    });
    expect(permRes.statusCode).toBe(200);
    expect(permRes.json().data.menus.length).toBe(1);
    expect(permRes.json().data.menus[0].children.length).toBe(1);

    // Missing permission returns 403
    const forbidRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/system/user/delete?id=${selfUserId}`,
      headers: { Authorization: `Bearer ${selfUserToken}` },
    });
    expect(forbidRes.statusCode).toBe(403);
  });

  it('performs soft delete instead of hard delete and blocks disabled user login', async () => {
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/system/user/delete?id=${selfUserId}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    // Row still exists in DB with deleted = true
    const [row] = await db.select().from(sysUser).where(eq(sysUser.id, selfUserId));
    expect(row).toBeTruthy();
    expect(row.deleted).toBe(true);

    // Deleted user cannot log in
    const retryLogin = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: `selfuser_${suffix}`, password: 'Password123' },
    });
    expect(retryLogin.json().code).not.toBe(0);
  });
});
