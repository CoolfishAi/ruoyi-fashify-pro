import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '@/app';
import { db } from '@/framework/database';
import { DATA_SCOPE, redisKeys } from '@/framework/security/constants';
import { infraConfig } from '@/modules/infra/config/schema';
import { sysDept } from '@/modules/system/dept/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysUser, sysUserRole } from '@/modules/system/user/schema';

describe('Security Hardening: Data Scopes, Session Revocation, Captcha, Lockout & Job Locks', () => {
  let app: FastifyInstance;
  let adminToken = '';
  let childDeptId = 0;
  let scopeRoleId = 0;
  let dept2UserId = 0;
  let childDeptUserId = 0;
  let dept3UserId = 0;
  const suffix = Date.now().toString(36);
  const dept2Username = `scope_d2_${suffix}`;
  const childUsername = `scope_ch_${suffix}`;
  const dept3Username = `scope_d3_${suffix}`;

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

    // Create child dept under dept 2 (研发中心)
    const deptRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/dept/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { parentId: 2, name: `SubRD_${suffix}`, sort: 1, status: 0 },
    });
    childDeptId = deptRes.json().data.id;

    // Create role with user query permission and initial DEPT data scope
    const roleRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/role/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: `ScopeRole_${suffix}`, code: `scope_${suffix}`, sort: 10, status: 0, dataScope: DATA_SCOPE.DEPT },
    });
    scopeRoleId = roleRes.json().data.id;

    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-menu',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, menuIds: [1, 10] },
    });

    // Create 3 users across dept 2, childDept, and dept 3
    const [u2, uChild, u3] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { username: dept2Username, password: 'Password123', nickname: 'Dept2 User', deptId: 2, roleIds: [scopeRoleId] },
      }),
      app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { username: childUsername, password: 'Password123', nickname: 'Child Dept User', deptId: childDeptId },
      }),
      app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { username: dept3Username, password: 'Password123', nickname: 'Dept3 User', deptId: 3 },
      }),
    ]);

    dept2UserId = u2.json().data.id;
    childDeptUserId = uChild.json().data.id;
    dept3UserId = u3.json().data.id;
  });

  afterAll(async () => {
    await db
      .update(infraConfig)
      .set({ value: 'false' })
      .where(eq(infraConfig.key, 'sys.account.captchaEnabled'));

    const userIds = [dept2UserId, childDeptUserId, dept3UserId].filter(Boolean);
    if (userIds.length > 0) {
      await db.delete(sysUserRole).where(inArray(sysUserRole.userId, userIds));
      await db.delete(sysUser).where(inArray(sysUser.id, userIds));
    }
    if (scopeRoleId) {
      await db.delete(sysRoleMenu).where(eq(sysRoleMenu.roleId, scopeRoleId));
      await db.delete(sysRole).where(eq(sysRole.id, scopeRoleId));
    }
    if (childDeptId) {
      await db.delete(sysDept).where(eq(sysDept.id, childDeptId));
    }
    await app.redis.del(redisKeys.loginFail(1, `lock_target_${suffix}`));
    await app.redis.del(redisKeys.jobLock(1));
    await app.close();
  });

  it('enforces DEPT, DEPT_AND_CHILD, and CUSTOM data scopes accurately', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: dept2Username, password: 'Password123' },
    });
    const token = loginRes.json().data.accessToken as string;

    // 1. DEPT scope: sees dept2User, not childDeptUser or dept3User
    const deptOnly = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=100',
      headers: { Authorization: `Bearer ${token}` },
    });
    const deptOnlyIds = (deptOnly.json().data.list as Array<{ id: number }>).map((u) => u.id);
    expect(deptOnlyIds).toContain(dept2UserId);
    expect(deptOnlyIds).not.toContain(childDeptUserId);
    expect(deptOnlyIds).not.toContain(dept3UserId);

    // 2. Switch to DEPT_AND_CHILD: sees dept2User + childDeptUser, still not dept3User
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-data-scope',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, dataScope: DATA_SCOPE.DEPT_AND_CHILD, dataScopeDeptIds: [] },
    });

    const deptAndChild = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=100',
      headers: { Authorization: `Bearer ${token}` },
    });
    const deptAndChildIds = (deptAndChild.json().data.list as Array<{ id: number }>).map((u) => u.id);
    expect(deptAndChildIds).toContain(dept2UserId);
    expect(deptAndChildIds).toContain(childDeptUserId);
    expect(deptAndChildIds).not.toContain(dept3UserId);

    // 3. Switch to CUSTOM [dept 3]: sees dept3User, not childDeptUser
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-data-scope',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, dataScope: DATA_SCOPE.CUSTOM, dataScopeDeptIds: [3] },
    });

    const customOnly = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=100',
      headers: { Authorization: `Bearer ${token}` },
    });
    const customIds = (customOnly.json().data.list as Array<{ id: number }>).map((u) => u.id);
    expect(customIds).toContain(dept3UserId);
    expect(customIds).not.toContain(childDeptUserId);
  });

  it('revokes other sessions on self password change and revokes all sessions on admin password reset or disable', async () => {
    const sessA = (
      await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'Password123' },
      })
    ).json().data;
    const sessB = (
      await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'Password123' },
      })
    ).json().data;

    // Self password change via session A must keep A alive and kick B (access + refresh)
    const changeRes = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/profile/password',
      headers: { Authorization: `Bearer ${sessA.accessToken}` },
      payload: { oldPassword: 'Password123', newPassword: 'NewPassword456' },
    });
    expect(changeRes.statusCode).toBe(200);

    const checkA = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/profile',
      headers: { Authorization: `Bearer ${sessA.accessToken}` },
    });
    expect(checkA.statusCode).toBe(200);

    const checkB = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/profile',
      headers: { Authorization: `Bearer ${sessB.accessToken}` },
    });
    expect(checkB.statusCode).toBe(401);

    const refreshB = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: sessB.refreshToken },
    });
    expect(refreshB.statusCode).toBe(401);

    // Admin password reset must revoke session A AND orphaned refresh tokens whose session key expired
    const sessBPayload = JSON.parse(Buffer.from((sessA.accessToken as string).split('.')[1], 'base64url').toString('utf8')) as { jti: string };
    // Simulate session A's 2h session key expiring while its 7d refresh token still exists in Redis
    await app.redis.del(redisKeys.session(sessBPayload.jti));

    const resetRes = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/update-password',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: dept2UserId, password: 'ResetPassword789' },
    });
    expect(resetRes.statusCode).toBe(200);

    const checkAAfterReset = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/profile',
      headers: { Authorization: `Bearer ${sessA.accessToken}` },
    });
    expect(checkAAfterReset.statusCode).toBe(401);

    const refreshAAfterReset = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: sessA.refreshToken },
    });
    expect(refreshAAfterReset.statusCode).toBe(401);

    // Login with reset password, then disable user -> immediate 401
    const sessC = (
      await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'ResetPassword789' },
      })
    ).json().data;
    expect(sessC.accessToken).toBeTruthy();

    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/update-status',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: dept2UserId, status: 1 },
    });

    const checkC = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/profile',
      headers: { Authorization: `Bearer ${sessC.accessToken}` },
    });
    expect(checkC.statusCode).toBe(401);
  });

  it('enforces math captcha when enabled and rejects replay', async () => {
    await db
      .update(infraConfig)
      .set({ value: 'true' })
      .where(eq(infraConfig.key, 'sys.account.captchaEnabled'));

    try {
      const cap1 = (await app.inject({ method: 'GET', url: '/admin-api/system/auth/captcha' })).json().data;
      expect(cap1.enabled).toBe(true);
      expect(cap1.captchaId).toBeTruthy();

      // Wrong answer fails
      const badCap = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: 'admin', password: 'admin123', captchaId: cap1.captchaId, captchaCode: '999' },
      });
      expect(badCap.json().code).toBe(1002000005);

      // Fresh captcha with parsed correct answer succeeds
      const cap2 = (await app.inject({ method: 'GET', url: '/admin-api/system/auth/captcha' })).json().data;
      const match = /(\d+)\s*\+\s*(\d+)\s*=\s*\?/.exec(cap2.svg);
      expect(match).toBeTruthy();
      const answer = String(Number(match![1]) + Number(match![2]));

      const okLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: 'admin', password: 'admin123', captchaId: cap2.captchaId, captchaCode: answer },
      });
      expect(okLogin.json().code).toBe(0);

      // Replay of same captchaId must fail (atomic GETDEL)
      const replayLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: 'admin', password: 'admin123', captchaId: cap2.captchaId, captchaCode: answer },
      });
      expect(replayLogin.json().code).toBe(1002000005);
    } finally {
      await db
        .update(infraConfig)
        .set({ value: 'false' })
        .where(eq(infraConfig.key, 'sys.account.captchaEnabled'));
    }
  });

  it('locks username after 5 consecutive failed logins', async () => {
    const targetUser = `lock_target_${suffix}`;
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: targetUser, password: 'wrong_password' },
      });
      expect(res.json().code).toBe(1002000000);
    }

    const lockedRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: targetUser, password: 'wrong_password' },
    });
    expect(lockedRes.json().code).toBe(1002000004);
  });

  it('prevents overlapping job execution via Redis distributed lock and releases lock cleanly', async () => {
    const lockKey = redisKeys.jobLock(1);
    await app.redis.set(lockKey, 'external-worker-token', 'PX', 30_000);

    const contended = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/job/trigger',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: 1 },
    });
    expect(contended.statusCode).toBe(200);
    expect(contended.json().data.status).toBe(1);
    expect(contended.json().data.result).toContain('already running');

    await app.redis.del(lockKey);

    const success = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/job/trigger',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: 1 },
    });
    expect(success.statusCode).toBe(200);
    expect(success.json().data.status).toBe(0);
    // Lock must be released after completion
    expect(await app.redis.get(lockKey)).toBeNull();
  });
});
