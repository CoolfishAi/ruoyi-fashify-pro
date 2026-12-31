import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, resolveTrustProxy } from '@/app';
import { db } from '@/framework/database';
import { exportToExcelBuffer, parseExcelBuffer } from '@/framework/excel';
import { DATA_SCOPE, redisKeys } from '@/framework/security/constants';
import { getStorageDriver } from '@/framework/storage';
import { infraConfig } from '@/modules/infra/config/schema';
import { infraFile } from '@/modules/infra/file/schema';
import { infraOperateLog } from '@/modules/infra/log/schema';
import { sysDept } from '@/modules/system/dept/schema';
import { sysDictData, sysDictType } from '@/modules/system/dict/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenantPackage } from '@/modules/system/tenant/schema';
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

    const refreshC = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: sessC.refreshToken },
    });
    expect(refreshC.statusCode).toBe(401);

    // Re-enable, log in fresh, and verify DELETE /user/delete revokes access + refresh tokens
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/update-status',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: dept2UserId, status: 0 },
    });
    const sessD = (
      await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'ResetPassword789' },
      })
    ).json().data;
    expect(sessD.accessToken).toBeTruthy();

    const delUserRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/system/user/delete?id=${dept2UserId}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delUserRes.statusCode).toBe(200);

    const checkD = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/profile',
      headers: { Authorization: `Bearer ${sessD.accessToken}` },
    });
    expect(checkD.statusCode).toBe(401);

    const refreshD = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: sessD.refreshToken },
    });
    expect(refreshD.statusCode).toBe(401);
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

  it('publishes job sync event over Redis Pub/Sub when job status updates', async () => {
    const sub = app.redis.duplicate();
    try {
      await sub.subscribe(redisKeys.jobSyncChannel());
      const received = new Promise<{ jobId: number }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for job sync Pub/Sub message')), 3000);
        sub.on('message', (_channel, raw) => {
          clearTimeout(timer);
          resolve(JSON.parse(raw) as { jobId: number });
        });
      });

      const updateRes = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/job/update-status',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: 1, status: 1 },
      });
      expect(updateRes.statusCode).toBe(200);

      const event = await received;
      expect(event.jobId).toBe(1);
    } finally {
      await sub.quit().catch(() => {});
    }
  });

  it('parses TRUST_PROXY safely and trusts only 1 hop by default', async () => {
    const defaultFn = resolveTrustProxy(undefined);
    expect(typeof defaultFn).toBe('function');
    if (typeof defaultFn === 'function') {
      expect(defaultFn('10.0.0.2', 0)).toBe(true);
      expect(defaultFn('203.0.113.5', 1)).toBe(false);
    }
    expect(resolveTrustProxy('false')).toBe(false);
    expect(resolveTrustProxy('0')).toBe(false);
    expect(resolveTrustProxy('true')).toBe(true);
    const twoHopFn = resolveTrustProxy('2');
    expect(typeof twoHopFn).toBe('function');
    if (typeof twoHopFn === 'function') {
      expect(twoHopFn('10.0.0.2', 0)).toBe(true);
      expect(twoHopFn('203.0.113.5', 1)).toBe(true);
      expect(twoHopFn('1.1.1.1', 2)).toBe(false);
    }
    expect(resolveTrustProxy('127.0.0.1')).toBe('127.0.0.1');

    const Fastify = (await import('fastify')).default;
    const probe1 = Fastify({ trustProxy: resolveTrustProxy(undefined) });
    probe1.get('/ip', async (req) => ({ ip: req.ip }));
    const res1 = await probe1.inject({
      method: 'GET',
      url: '/ip',
      remoteAddress: '10.0.0.2',
      headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.5' },
    });
    expect(res1.json().ip).toBe('203.0.113.5');
    await probe1.close();

    const probe2 = Fastify({ trustProxy: resolveTrustProxy('2') });
    probe2.get('/ip', async (req) => ({ ip: req.ip }));
    const res2 = await probe2.inject({
      method: 'GET',
      url: '/ip',
      remoteAddress: '10.0.0.2',
      headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.5' },
    });
    expect(res2.json().ip).toBe('1.1.1.1');
    await probe2.close();
  });

  it('serves non-ASCII active HTML uploads with RFC 5987 attachment header instead of 500', async () => {
    const boundary = '----RuoYiUnicodeFileTest';
    const body = Buffer.from(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="测试.html"',
        'Content-Type: text/html',
        '',
        '<script>alert(1)</script>',
        `--${boundary}--`,
        '',
      ].join('\r\n')
    );

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/file/upload?folder=default',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });
    expect(uploadRes.statusCode).toBe(200);
    const uploaded = uploadRes.json().data as { id: number; url: string };

    try {
      const dlRes = await app.inject({ method: 'GET', url: uploaded.url });
      expect(dlRes.statusCode).toBe(200);
      expect(dlRes.headers['content-type']).toBe('application/octet-stream');
      expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
      expect(dlRes.headers['content-security-policy']).toContain('sandbox');
      expect(String(dlRes.headers['content-disposition'])).toContain("filename*=UTF-8''");
    } finally {
      await app.inject({
        method: 'DELETE',
        url: `/admin-api/infra/file/delete?id=${uploaded.id}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      await db.delete(infraFile).where(eq(infraFile.id, uploaded.id));
    }
  });

  it('blocks self-role escalation, out-of-scope dept create, admin status tamper, and non-platform job reads', async () => {
    // Restore dept2UserId (status=0, deleted=false) and grant create/update/job:query menus under DEPT scope
    await db.update(sysUser).set({ status: 0, deleted: false }).where(eq(sysUser.id, dept2UserId));
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-data-scope',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, dataScope: DATA_SCOPE.DEPT, dataScopeDeptIds: [] },
    });
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-menu',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, menuIds: [1, 2, 10, 101, 102, 23] },
    });
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/update-password',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: dept2UserId, password: 'Password123' },
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: dept2Username, password: 'Password123' },
    });
    const scopedToken = loginRes.json().data.accessToken as string;

    const outOfScopeCreate = await app.inject({
      method: 'POST',
      url: '/admin-api/system/user/create',
      headers: { Authorization: `Bearer ${scopedToken}` },
      payload: { username: `oos_${suffix}`, password: 'Password123', nickname: 'OOS', deptId: 3 },
    });
    expect(outOfScopeCreate.statusCode).toBe(403);

    const selfAssign = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/assign-role',
      headers: { Authorization: `Bearer ${scopedToken}` },
      payload: { userId: dept2UserId, roleIds: [1] },
    });
    expect(selfAssign.statusCode).toBe(403);

    const tamperAdminStatus = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/user/update-status',
      headers: { Authorization: `Bearer ${scopedToken}` },
      payload: { id: 1, status: 1 },
    });
    expect(tamperAdminStatus.statusCode).toBe(403);

    const jobRead = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/job/page',
      headers: { Authorization: `Bearer ${scopedToken}` },
    });
    expect(jobRead.statusCode).toBe(403);
  });

  it('generates clean codegen previews without unused imports or legacy apiRequest', async () => {
    const postPreview = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/codegen/preview?tableName=sys_post',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(postPreview.statusCode).toBe(200);
    const postFiles = postPreview.json().data.files as Array<{ filename: string; content: string }>;
    const postRoutes = postFiles.find((f) => f.filename.endsWith('/routes.ts'))!.content;
    const postVue = postFiles.find((f) => f.filename.endsWith('/index.vue'))!.content;
    const postReactFile = postFiles.find((f) => f.filename.endsWith('/index.tsx'));
    expect(postReactFile).toBeDefined();
    const postReact = postReactFile!.content;
    expect(postRoutes).not.toContain('requirePlatformAdmin');
    expect(postRoutes).not.toContain('toIso');
    expect(postVue).toContain('http.get<PageData<Record<string, unknown>>>');
    expect(postVue).not.toContain('apiRequest');
    expect(postReact).toContain('ProTable');
    expect(postReact).toContain('unwrapApi');
    expect(postReact).toContain('getAdminApiBizSysPostPage');
    expect(postReact).not.toContain('@/utils/request');
    expect(postReact).not.toContain('axios');

    const cfgPreview = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/codegen/preview?tableName=infra_config',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(cfgPreview.statusCode).toBe(200);
    const cfgRoutes = (cfgPreview.json().data.files as Array<{ filename: string; content: string }>).find((f) =>
      f.filename.endsWith('/routes.ts')
    )!.content;
    expect(cfgRoutes).toContain('requirePlatformAdmin()');
  });

  it('enforces signed/authenticated tenant-scoped file serving and private cache headers', async () => {
    const boundary = '----SecFileBoundary';
    const content = 'Tenant1 secret document';
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="secret.txt"',
      'Content-Type: text/plain',
      '',
      content,
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/file/upload?folder=document',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(uploadRes.statusCode).toBe(200);
    const file = uploadRes.json().data as { id: number; path: string; url: string };

    try {
      const unsignedRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/file/content/${file.path}`,
      });
      expect(unsignedRes.statusCode).toBe(401);

      const tamperedRes = await app.inject({
        method: 'GET',
        url: file.url.replace(/tid=1/, 'tid=2'),
      });
      expect(tamperedRes.statusCode).toBe(401);

      const signedRes = await app.inject({ method: 'GET', url: file.url });
      expect(signedRes.statusCode).toBe(200);
      expect(signedRes.body).toBe(content);
      expect(signedRes.headers['cache-control']).toContain('private');
    } finally {
      await app.inject({
        method: 'DELETE',
        url: `/admin-api/infra/file/delete?id=${file.id}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      await db.delete(infraFile).where(eq(infraFile.id, file.id));
    }
  });

  it('blocks role super_admin tampering, privilege escalation, non-id=1 platform admin takeover, and unpermitted overview log leakage', async () => {
    const delRoleRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/role/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: `DelRole_${suffix}`, code: `del_${suffix}`, sort: 20, status: 0, dataScope: DATA_SCOPE.DEPT },
    });
    const delRoleId = delRoleRes.json().data.id as number;
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-menu',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: delRoleId, menuIds: [1, 10, 102, 11, 112] },
    });

    const [delUserRes, secondAdminRes] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { username: `del_u_${suffix}`, password: 'Password123', nickname: 'Delegated', deptId: 2, roleIds: [delRoleId] },
      }),
      app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { username: `admin2_${suffix}`, password: 'Password123', nickname: 'Second Admin', deptId: 2, roleIds: [1] },
      }),
    ]);
    const delUserId = delUserRes.json().data.id as number;
    const secondAdminId = secondAdminRes.json().data.id as number;

    try {
      const delLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: `del_u_${suffix}`, password: 'Password123' },
      });
      const delToken = delLogin.json().data.accessToken as string;

      const disableSuper = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/role/update',
        headers: { Authorization: `Bearer ${delToken}` },
        payload: { id: 1, name: '超级管理员', code: 'super_admin', sort: 1, status: 1 },
      });
      expect(disableSuper.statusCode).toBe(403);

      const escMenu = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/role/assign-menu',
        headers: { Authorization: `Bearer ${delToken}` },
        payload: { roleId: delRoleId, menuIds: [1, 16, 161] },
      });
      expect(escMenu.statusCode).toBe(403);

      const escScope = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/role/assign-data-scope',
        headers: { Authorization: `Bearer ${delToken}` },
        payload: { roleId: delRoleId, dataScope: DATA_SCOPE.ALL, dataScopeDeptIds: [] },
      });
      expect(escScope.statusCode).toBe(403);

      const takeover = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/update-password',
        headers: { Authorization: `Bearer ${delToken}` },
        payload: { id: secondAdminId, password: 'HijackedPassword1' },
      });
      expect(takeover.statusCode).toBe(403);

      const [menuListRes, cfgPageRes, overviewRes] = await Promise.all([
        app.inject({ method: 'GET', url: '/admin-api/system/menu/list', headers: { Authorization: `Bearer ${delToken}` } }),
        app.inject({ method: 'GET', url: '/admin-api/infra/config/page', headers: { Authorization: `Bearer ${delToken}` } }),
        app.inject({ method: 'GET', url: '/admin-api/infra/monitor/overview', headers: { Authorization: `Bearer ${delToken}` } }),
      ]);
      expect(menuListRes.statusCode).toBe(403);
      expect(cfgPageRes.statusCode).toBe(403);
      expect(overviewRes.statusCode).toBe(200);
      expect(overviewRes.json().data.recentLogs).toEqual([]);

      const avBoundary = '----AvatarBoundary';
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const avPayload = Buffer.concat([
        Buffer.from(
          `--${avBoundary}\r\nContent-Disposition: form-data; name="file"; filename="av.png"\r\nContent-Type: image/png\r\n\r\n`
        ),
        pngBytes,
        Buffer.from(`\r\n--${avBoundary}--\r\n`),
      ]);
      const avRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/profile/avatar',
        headers: {
          Authorization: `Bearer ${delToken}`,
          'content-type': `multipart/form-data; boundary=${avBoundary}`,
        },
        payload: avPayload,
      });
      expect(avRes.statusCode).toBe(200);
      expect(avRes.json().data.url).toContain('sig=');
      const avPath = (avRes.json().data.url as string).split('/content/')[1].split('?')[0];
      await db.delete(infraFile).where(eq(infraFile.path, avPath));
      await getStorageDriver().remove(avPath);
    } finally {
      await db.delete(sysUserRole).where(inArray(sysUserRole.userId, [delUserId, secondAdminId]));
      await db.delete(sysUser).where(inArray(sysUser.id, [delUserId, secondAdminId]));
      await db.delete(sysRoleMenu).where(eq(sysRoleMenu.roleId, delRoleId));
      await db.delete(sysRole).where(eq(sysRole.id, delRoleId));
    }
  });

  it('revokes paired refresh token on logout without body, redacts hidden config in audit log, and preserves hidden value on edit', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'admin123' },
    });
    const { accessToken, refreshToken } = loginRes.json().data as { accessToken: string; refreshToken: string };
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/logout',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(logoutRes.statusCode).toBe(200);
    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);

    const secretKey = `sec.secret.${suffix}`;
    const secretVal = `TOP_SECRET_${suffix}`;
    const cfgCreate = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/config/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { category: 'security', name: 'Secret Key', key: secretKey, value: secretVal, visible: false, remark: 'v1' },
    });
    expect(cfgCreate.statusCode).toBe(200);
    const cfgId = cfgCreate.json().data.id as number;

    try {
      const cfgUpdate = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/config/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: cfgId, category: 'security', name: 'Secret Key Renamed', visible: false, remark: 'v2' },
      });
      expect(cfgUpdate.statusCode).toBe(200);

      const [stored] = await db.select().from(infraConfig).where(eq(infraConfig.id, cfgId));
      expect(stored.value).toBe(secretVal);
      expect(stored.remark).toBe('v2');

      const logs = await db
        .select({ detail: infraOperateLog.detail })
        .from(infraOperateLog)
        .where(eq(infraOperateLog.module, 'infra/config'));
      expect(logs.some((l) => l.detail.includes(secretVal))).toBe(false);

      const revealWithoutValue = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/config/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: cfgId, category: 'security', name: 'Secret Key Reveal', visible: true, remark: 'v3' },
      });
      expect(revealWithoutValue.json().code).toBe(400);

      const revealWithValue = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/config/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          id: cfgId,
          category: 'security',
          name: 'Secret Key Reveal',
          value: 'PUBLIC_VALUE',
          visible: true,
          remark: 'v3',
        },
      });
      expect(revealWithValue.statusCode).toBe(200);
    } finally {
      await db.delete(infraConfig).where(eq(infraConfig.id, cfgId));
    }
  });

  it('blocks profile avatar file-signing oracle, signs avatars in user page/get, and protects initial super_admin role', async () => {
    const boundary = '----RuoYiOracleGuardTest';
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const secretUpload = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/file/upload?folder=confidential',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="secret.png"\r\nContent-Type: image/png\r\n\r\n`
        ),
        pngBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(secretUpload.statusCode).toBe(200);
    const secretFile = secretUpload.json().data as { id: number; path: string; url: string };
    const unsignedPathUrl = secretFile.url.split('?')[0];

    const avatarUpload = await app.inject({
      method: 'POST',
      url: '/admin-api/system/user/profile/avatar',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="admin.png"\r\nContent-Type: image/png\r\n\r\n`
        ),
        pngBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(avatarUpload.statusCode).toBe(200);
    const uploadedAvatarUrl = avatarUpload.json().data.url as string;

    try {
      await db.update(sysUser).set({ status: 0, deleted: false }).where(eq(sysUser.id, dept2UserId));
      await app.inject({
        method: 'PUT',
        url: '/admin-api/system/role/assign-menu',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { roleId: scopeRoleId, menuIds: [1] },
      });
      await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/update-password',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: dept2UserId, password: 'Password123' },
      });
      const lowLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'Password123' },
      });
      const lowToken = lowLogin.json().data.accessToken as string;

      const oraclePathRes = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/profile',
        headers: { Authorization: `Bearer ${lowToken}` },
        payload: { nickname: 'LowUser', avatar: unsignedPathUrl },
      });
      expect(oraclePathRes.statusCode).toBe(403);

      const oracleRawRes = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/profile',
        headers: { Authorization: `Bearer ${lowToken}` },
        payload: { nickname: 'LowUser', avatar: secretFile.path },
      });
      expect(oracleRawRes.json().code).toBe(400);

      const userGetRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/get?id=1',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(userGetRes.statusCode).toBe(200);
      const getAvatar = userGetRes.json().data.avatar as string;
      expect(getAvatar).toContain('sig=');
      const avatarFetch = await app.inject({ method: 'GET', url: getAvatar });
      expect(avatarFetch.statusCode).toBe(200);

      const userPageRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/page?pageNo=1&pageSize=10&username=admin',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(userPageRes.statusCode).toBe(200);
      const adminRow = (userPageRes.json().data.list as Array<{ id: number; avatar: string }>).find(
        (u) => u.id === 1
      );
      expect(adminRow?.avatar).toContain('sig=');

      const stripAdminRole = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/assign-role',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { userId: 1, roleIds: [] },
      });
      expect(stripAdminRole.json().code).toBe(400);

      const stripViaUpdate = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/user/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: 1, nickname: '超级管理员', deptId: 1, status: 0, roleIds: [] },
      });
      expect(stripViaUpdate.json().code).toBe(400);
    } finally {
      await db.update(sysUser).set({ avatar: '' }).where(eq(sysUser.id, 1));
      await app.inject({
        method: 'DELETE',
        url: `/admin-api/infra/file/delete?id=${secretFile.id}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      await db.delete(infraFile).where(eq(infraFile.id, secretFile.id));
      const avatarPath = uploadedAvatarUrl.split('/admin-api/infra/file/content/')[1]?.split('?')[0];
      if (avatarPath) {
        const rows = await db.select({ id: infraFile.id }).from(infraFile).where(eq(infraFile.path, avatarPath));
        for (const row of rows) {
          await app.inject({
            method: 'DELETE',
            url: `/admin-api/infra/file/delete?id=${row.id}`,
            headers: { Authorization: `Bearer ${adminToken}` },
          });
          await db.delete(infraFile).where(eq(infraFile.id, row.id));
        }
      }
    }
  });

  it('hardens disabled dict lookup, notify target validation, Excel formula/row limits, codegen tenantId, online super_admin guard, and tenant package validation', async () => {
    // M3: disabled dict type returns [] instead of stale items
    const dictKey = `disabled_dict_${suffix}`;
    const dtRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/dict/type/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: 'Temp Dict', type: dictKey, status: 0 },
    });
    const dictTypeId = dtRes.json().data.id as number;
    const ddRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/dict/data/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { dictType: dictKey, label: 'ItemA', value: 'a', sort: 1, status: 0 },
    });
    const dictDataId = ddRes.json().data.id as number;

    try {
      await app.inject({
        method: 'PUT',
        url: '/admin-api/system/dict/type/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: dictTypeId, name: 'Temp Dict', status: 1 },
      });
      const listRes = await app.inject({
        method: 'GET',
        url: `/admin-api/system/dict/data/list-by-type?dictType=${dictKey}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().data).toEqual([]);
    } finally {
      await db.delete(sysDictData).where(eq(sysDictData.id, dictDataId));
      await db.delete(sysDictType).where(eq(sysDictType.id, dictTypeId));
      await app.redis.del(redisKeys.dictCache(dictKey));
    }

    // M4: notify/send rejects nonexistent userId with 404
    const badNotify = await app.inject({
      method: 'POST',
      url: '/admin-api/system/notify/send',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { userId: 999_999, title: 'Ghost', content: 'Target missing' },
    });
    expect(badNotify.statusCode).toBe(404);

    // M5: Excel export neutralizes formula triggers & parseExcelBuffer enforces maxRows
    const xlsxBuf = await exportToExcelBuffer(
      'Test',
      [{ header: 'Name', key: 'name' }],
      [{ name: '=CMD|"/C calc"!A0' }, { name: 'safe_value' }]
    );
    const parsed = await parseExcelBuffer(xlsxBuf, ['name']);
    expect(parsed[0].name).toBe(`'=CMD|"/C calc"!A0`);
    expect(parsed[1].name).toBe('safe_value');
    await expect(parseExcelBuffer(xlsxBuf, ['name'], 1)).rejects.toThrow(/最多导入 1 行/);

    // M7: codegen for tenant table emits tenantId: getCurrentTenantId()
    const postPreview = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/codegen/preview?tableName=sys_post',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const postRoutes = (postPreview.json().data.files as Array<{ filename: string; content: string }>).find((f) =>
      f.filename.endsWith('/routes.ts')
    )!.content;
    expect(postRoutes).toContain('getCurrentTenantId');
    expect(postRoutes).toContain('tenantId: getCurrentTenantId()');

    // M9: non-platform-admin with system:online:delete cannot force-logout super_admin session
    await db.update(sysUser).set({ status: 0, deleted: false }).where(eq(sysUser.id, dept2UserId));
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-data-scope',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, dataScope: DATA_SCOPE.ALL, dataScopeDeptIds: [] },
    });
    await app.inject({
      method: 'PUT',
      url: '/admin-api/system/role/assign-menu',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { roleId: scopeRoleId, menuIds: [1, 18, 181] },
    });
    const opLogin = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: dept2Username, password: 'Password123' },
    });
    const opToken = opLogin.json().data.accessToken as string;
    const adminPayload = JSON.parse(Buffer.from(adminToken.split('.')[1], 'base64url').toString('utf8')) as {
      jti: string;
    };
    const kickAdminRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/system/online/force-logout?jti=${adminPayload.jti}`,
      headers: { Authorization: `Bearer ${opToken}` },
    });
    expect(kickAdminRes.statusCode).toBe(403);

    // L1: tenant package deduplicates menuIds, rejects invalid menu IDs, and tenant 1 rejects past expireTime
    const badPkg = await app.inject({
      method: 'POST',
      url: '/admin-api/system/tenant/package/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: `BadPkg_${suffix}`, status: 0, menuIds: [999_999] },
    });
    expect(badPkg.json().code).toBe(400);

    const dupPkg = await app.inject({
      method: 'POST',
      url: '/admin-api/system/tenant/package/create',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: `DupPkg_${suffix}`, status: 0, menuIds: [1, 10, 10] },
    });
    const dupPkgId = dupPkg.json().data.id as number;
    try {
      const [pkgRow] = await db.select().from(sysTenantPackage).where(eq(sysTenantPackage.id, dupPkgId));
      expect(pkgRow.menuIds).toEqual([1, 10]);
    } finally {
      await db.delete(sysTenantPackage).where(eq(sysTenantPackage.id, dupPkgId));
    }

    const pastPlatformExpire = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/tenant/update',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        id: 1,
        name: '默认租户',
        packageId: 1,
        accountCount: 999,
        status: 0,
        expireTime: '2020-01-01T00:00:00.000Z',
      },
    });
    expect(pastPlatformExpire.json().code).toBe(400);
  });
});
