import 'dotenv/config';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { inflateRawSync } from 'node:zlib';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, resolveTrustProxy } from '@/app';
import { db } from '@/framework/database';
import { exportToExcelBuffer, parseExcelBuffer } from '@/framework/excel';
import { DATA_SCOPE, redisKeys } from '@/framework/security/constants';
import { generateTotpCode } from '@/framework/security/totp';
import { getStorageDriver } from '@/framework/storage';
import { infraCodegenColumn, infraCodegenTable } from '@/modules/infra/codegen/schema';
import { infraConfig } from '@/modules/infra/config/schema';
import { infraFile } from '@/modules/infra/file/schema';
import { jobScheduler } from '@/modules/infra/job/scheduler';
import { infraJob, infraJobLog } from '@/modules/infra/job/schema';
import { infraLoginLog, infraOperateLog } from '@/modules/infra/log/schema';
import { infraMsgChannel, infraMsgLog, infraMsgTemplate } from '@/modules/infra/message/schema';
import { sysDept } from '@/modules/system/dept/schema';
import { sysDictData, sysDictType } from '@/modules/system/dict/schema';
import { sysMenu } from '@/modules/system/menu/schema';
import { sysNotice } from '@/modules/system/notice/schema';
import { sysNotifyMessage } from '@/modules/system/notify/schema';
import { sysRole, sysRoleMenu } from '@/modules/system/role/schema';
import { sysTenant, sysTenantPackage } from '@/modules/system/tenant/schema';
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
    expect(postVue).toContain('unwrapApi');
    expect(postVue).toContain('getAdminApiBizSysPostPage');
    expect(postVue).not.toContain('@/utils/request');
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

  it('preserves 5-level dept/menu trees, exposes recursive OpenAPI refs, indexes sessions in Redis, batches notice push & user import, and batch-cleans all log tables', async () => {
    // 1. Recursive 5-level dept tree (no 3-level truncation)
    const createdDeptIds: number[] = [];
    const createdMenuIds: number[] = [];
    let pushedNoticeId = 0;
    let tempTenantId = 0;
    let cleanupJobId = 0;
    let oldOpLogId = 0;
    let oldLoginLogId = 0;
    let oldJobLogId = 0;

    try {
      let parentDeptId = 1;
      for (let level = 2; level <= 5; level++) {
        const res = await app.inject({
          method: 'POST',
          url: '/admin-api/system/dept/create',
          headers: { Authorization: `Bearer ${adminToken}` },
          payload: { parentId: parentDeptId, name: `DeepDept_L${level}_${suffix}`, sort: level, status: 0 },
        });
        expect(res.statusCode).toBe(200);
        const id = res.json().data.id as number;
        createdDeptIds.push(id);
        parentDeptId = id;
      }

      const deptListRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/dept/list',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(deptListRes.statusCode).toBe(200);
      interface TreeLike {
        id: number;
        children?: TreeLike[];
      }
      const findNode = (nodes: TreeLike[], targetId: number): TreeLike | undefined => {
        for (const node of nodes) {
          if (node.id === targetId) return node;
          if (node.children) {
            const hit = findNode(node.children, targetId);
            if (hit) return hit;
          }
        }
        return undefined;
      };
      const deepDeptLeafId = createdDeptIds[createdDeptIds.length - 1];
      expect(findNode(deptListRes.json().data as TreeLike[], deepDeptLeafId)).toBeDefined();

      const deptSimpleRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/dept/simple-list',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(findNode(deptSimpleRes.json().data as TreeLike[], deepDeptLeafId)).toBeDefined();

      // 2. Recursive 5-level menu tree & OpenAPI $ref components
      let parentMenuId = 0;
      for (let level = 1; level <= 5; level++) {
        const res = await app.inject({
          method: 'POST',
          url: '/admin-api/system/menu/create',
          headers: { Authorization: `Bearer ${adminToken}` },
          payload: {
            parentId: parentMenuId,
            name: `DeepMenu_L${level}_${suffix}`,
            permission: '',
            type: level === 5 ? 2 : 1,
            sort: level,
            path: `/deep-${suffix}-l${level}`,
            component: level === 5 ? 'dashboard/index' : '',
            icon: 'Menu',
            visible: true,
            keepAlive: true,
            status: 0,
          },
        });
        expect(res.statusCode).toBe(200);
        const id = res.json().data.id as number;
        createdMenuIds.push(id);
        parentMenuId = id;
      }

      const deepMenuLeafId = createdMenuIds[createdMenuIds.length - 1];
      const menuListRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/menu/list',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(findNode(menuListRes.json().data as TreeLike[], deepMenuLeafId)).toBeDefined();

      const permInfoRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/auth/get-permission-info',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(findNode(permInfoRes.json().data.menus as TreeLike[], deepMenuLeafId)).toBeDefined();

      const specRes = await app.inject({ method: 'GET', url: '/docs/json' });
      const spec = specRes.json() as {
        components?: { schemas?: Record<string, { properties?: { children?: { items?: { $ref?: string } } } }> };
      };
      expect(spec.components?.schemas?.DeptTreeNode?.properties?.children?.items?.$ref).toBe(
        '#/components/schemas/DeptTreeNode'
      );
      expect(spec.components?.schemas?.MenuTreeNode?.properties?.children?.items?.$ref).toBe(
        '#/components/schemas/MenuTreeNode'
      );

      // 3. Redis session secondary indexes + O(1) force-logout
      const loginIdxRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: 'admin', password: 'admin123' },
      });
      const idxData = loginIdxRes.json().data as { accessToken: string; refreshToken: string };
      const idxAccessPayload = JSON.parse(
        Buffer.from(idxData.accessToken.split('.')[1], 'base64url').toString('utf8')
      ) as { jti: string };
      const idxRefreshPayload = JSON.parse(
        Buffer.from(idxData.refreshToken.split('.')[1], 'base64url').toString('utf8')
      ) as { jti: string };

      expect(await app.redis.sismember(redisKeys.userSessions(1, 1), idxAccessPayload.jti)).toBe(1);
      expect(await app.redis.sismember(redisKeys.userRefreshTokens(1, 1), idxRefreshPayload.jti)).toBe(1);
      expect(await app.redis.sismember(redisKeys.tenantUsers(1), '1')).toBe(1);

      const forceKick = await app.inject({
        method: 'DELETE',
        url: `/admin-api/system/online/force-logout?jti=${idxAccessPayload.jti}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(forceKick.statusCode).toBe(200);
      expect(await app.redis.sismember(redisKeys.userSessions(1, 1), idxAccessPayload.jti)).toBe(0);
      expect(await app.redis.sismember(redisKeys.userRefreshTokens(1, 1), idxRefreshPayload.jti)).toBe(0);

      // 4. Batched notice push creates notify messages
      const noticeRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/notice/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { title: `BatchNotice_${suffix}`, type: 1, content: 'Batch push body', status: 0 },
      });
      pushedNoticeId = noticeRes.json().data.id as number;
      const pushRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/notice/push',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { id: pushedNoticeId },
      });
      expect(pushRes.statusCode).toBe(200);
      expect((pushRes.json().data as { pushedCount: number }).pushedCount).toBeGreaterThanOrEqual(1);

      // 5. Transactional, deduplicated, quota-locked user Excel import
      const tempTenantRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/tenant/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          name: `ImportTenant_${suffix}`,
          contactName: 'Owner',
          packageId: 1,
          accountCount: 2,
          status: 0,
          expireTime: '2035-01-01T00:00:00.000Z',
          adminUsername: `tadmin_${suffix}`,
          adminPassword: 'Password123',
        },
      });
      expect(tempTenantRes.statusCode).toBe(200);
      tempTenantId = tempTenantRes.json().data.id as number;

      const tLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': String(tempTenantId) },
        payload: { username: `tadmin_${suffix}`, password: 'Password123' },
      });
      const tToken = tLogin.json().data.accessToken as string;

      const importBuf = await exportToExcelBuffer(
        '用户导入',
        [
          { header: '用户名', key: 'username' },
          { header: '昵称', key: 'nickname' },
          { header: '密码', key: 'password' },
          { header: '手机号', key: 'mobile' },
          { header: '邮箱', key: 'email' },
        ],
        [
          { username: `imp1_${suffix}`, nickname: 'User 1', password: 'Password123', mobile: '', email: '' },
          { username: `imp1_${suffix}`, nickname: 'Dup In File', password: 'Password123', mobile: '', email: '' },
          { username: `bad_${suffix}`, nickname: 'Short Pwd', password: '123', mobile: '', email: '' },
          { username: `imp2_${suffix}`, nickname: 'Over Quota', password: 'Password123', mobile: '', email: '' },
        ]
      );

      const boundary = '----ImportBoundaryP0';
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="users.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      const importRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/import',
        headers: {
          Authorization: `Bearer ${tToken}`,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: Buffer.concat([head, importBuf, tail]),
      });
      expect(importRes.statusCode).toBe(200);
      const importBody = importRes.json().data as { created: number; skipped: number; errors: string[] };
      expect(importBody.created).toBe(1);
      expect(importBody.skipped).toBe(3);
      expect(importBody.errors.some((e) => e.includes('重复'))).toBe(true);
      expect(importBody.errors.some((e) => e.includes('额度上限'))).toBe(true);

      // 6. Batched cleanExpiredLogs cleans infra_operate_log, infra_login_log, and infra_job_log
      const expiredTime = new Date(Date.now() - 45 * 86400 * 1000);
      const [opRow] = await db
        .insert(infraOperateLog)
        .values({
          userId: 1,
          username: 'admin',
          module: `cleanup_${suffix}`,
          method: 'POST',
          url: '/admin-api/test',
          tenantId: 1,
          createTime: expiredTime,
          updateTime: expiredTime,
        })
        .returning({ id: infraOperateLog.id });
      oldOpLogId = opRow.id;

      const [loginRow] = await db
        .insert(infraLoginLog)
        .values({
          userId: 1,
          username: `cleanup_${suffix}`,
          result: 0,
          message: 'old',
          tenantId: 1,
          createTime: expiredTime,
          updateTime: expiredTime,
        })
        .returning({ id: infraLoginLog.id });
      oldLoginLogId = loginRow.id;

      const [jobRow] = await db
        .insert(infraJob)
        .values({
          name: `cleanup_test_${suffix}`,
          handlerName: 'cleanExpiredLogs',
          handlerParam: '{"retentionDays":30}',
          cronExpression: '0 0 1 1 *',
          status: 1,
        })
        .returning({ id: infraJob.id });
      cleanupJobId = jobRow.id;

      const [jobLogRow] = await db
        .insert(infraJobLog)
        .values({
          jobId: cleanupJobId,
          handlerName: 'cleanExpiredLogs',
          handlerParam: '{}',
          status: 0,
          duration: 1,
          result: 'old',
          beginTime: expiredTime,
          endTime: expiredTime,
          createTime: expiredTime,
          updateTime: expiredTime,
        })
        .returning({ id: infraJobLog.id });
      oldJobLogId = jobLogRow.id;

      const execRes = await jobScheduler.executeOnce(cleanupJobId, app.redis);
      expect(execRes.status).toBe(0);
      expect(execRes.result).toContain('operate logs');
      expect(execRes.result).toContain('login logs');
      expect(execRes.result).toContain('job logs');

      const [opStill] = await db.select().from(infraOperateLog).where(eq(infraOperateLog.id, oldOpLogId));
      const [loginStill] = await db.select().from(infraLoginLog).where(eq(infraLoginLog.id, oldLoginLogId));
      const [jobLogStill] = await db.select().from(infraJobLog).where(eq(infraJobLog.id, oldJobLogId));
      expect(opStill).toBeUndefined();
      expect(loginStill).toBeUndefined();
      expect(jobLogStill).toBeUndefined();
    } finally {
      if (createdDeptIds.length > 0) {
        await db.delete(sysDept).where(inArray(sysDept.id, createdDeptIds));
      }
      if (createdMenuIds.length > 0) {
        await db.delete(sysMenu).where(inArray(sysMenu.id, createdMenuIds));
      }
      if (pushedNoticeId) {
        await db.delete(sysNotifyMessage).where(eq(sysNotifyMessage.title, `BatchNotice_${suffix}`));
        await db.delete(sysNotice).where(eq(sysNotice.id, pushedNoticeId));
      }
      if (tempTenantId) {
        await db.delete(sysUserRole).where(eq(sysUserRole.tenantId, tempTenantId));
        await db.delete(sysRoleMenu).where(eq(sysRoleMenu.tenantId, tempTenantId));
        await db.delete(sysUser).where(eq(sysUser.tenantId, tempTenantId));
        await db.delete(sysRole).where(eq(sysRole.tenantId, tempTenantId));
        await db.delete(sysDept).where(eq(sysDept.tenantId, tempTenantId));
        await db.delete(sysTenant).where(eq(sysTenant.id, tempTenantId));
        await app.redis.del(redisKeys.tenantUsers(tempTenantId));
      }
      if (cleanupJobId) {
        await db.delete(infraJobLog).where(eq(infraJobLog.jobId, cleanupJobId));
        await db.delete(infraJob).where(eq(infraJob.id, cleanupJobId));
      }
      if (oldOpLogId) await db.delete(infraOperateLog).where(eq(infraOperateLog.id, oldOpLogId));
      if (oldLoginLogId) await db.delete(infraLoginLog).where(eq(infraLoginLog.id, oldLoginLogId));
      if (oldJobLogId) await db.delete(infraJobLog).where(eq(infraJobLog.id, oldJobLogId));
    }
  });

  it('streams file uploads/downloads with ETag/304 & HTTP Range 206, streams Excel exports, renews/times out job locks, and enforces dept data scope + cache', async () => {
    let uploadedFileId = 0;
    let uploadedFilePath = '';
    let watchdogJobId = 0;
    let timeoutJobId = 0;
    let createdInScopeDeptId = 0;

    try {
      // 1. Streaming file upload + ETag/304 + HTTP Range 206 + 416
      const boundary = '----StreamBoundaryP1';
      const content = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const payload = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="stream-test.txt"',
        'Content-Type: text/plain',
        '',
        content,
        `--${boundary}--`,
        '',
      ].join('\r\n');

      const uploadRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/file/upload?folder=streamtest',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });
      expect(uploadRes.statusCode).toBe(200);
      const uploaded = uploadRes.json().data as { id: number; path: string; url: string; size: number };
      uploadedFileId = uploaded.id;
      uploadedFilePath = uploaded.path;
      expect(uploaded.size).toBe(content.length);

      const fullRes = await app.inject({ method: 'GET', url: uploaded.url });
      expect(fullRes.statusCode).toBe(200);
      expect(fullRes.body).toBe(content);
      expect(fullRes.headers['accept-ranges']).toBe('bytes');
      const etag = fullRes.headers.etag as string;
      expect(etag).toBeTruthy();

      const notModRes = await app.inject({
        method: 'GET',
        url: uploaded.url,
        headers: { 'if-none-match': etag },
      });
      expect(notModRes.statusCode).toBe(304);

      const rangeRes = await app.inject({
        method: 'GET',
        url: uploaded.url,
        headers: { range: 'bytes=10-19' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.headers['content-range']).toBe(`bytes 10-19/${content.length}`);
      expect(rangeRes.body).toBe('ABCDEFGHIJ');

      const badRangeRes = await app.inject({
        method: 'GET',
        url: uploaded.url,
        headers: { range: 'bytes=999-1200' },
      });
      expect(badRangeRes.statusCode).toBe(416);

      // 2. Streaming Excel export produces a valid parseable workbook
      const exportRes = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/export',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(exportRes.statusCode).toBe(200);
      const exportedRows = await parseExcelBuffer(exportRes.rawPayload, [
        'id',
        'username',
        'nickname',
        'mobile',
        'email',
        'statusText',
        'createTime',
      ]);
      expect(exportedRows.some((r) => r.username === 'admin')).toBe(true);

      // 3. Job lock renewal watchdog keeps lock alive beyond initial TTL, and timeout aborts hung job
      const [wdJob] = await db
        .insert(infraJob)
        .values({
          name: `watchdog_job_${suffix}`,
          handlerName: 'demoHeartbeat',
          handlerParam: '{"delayMs":260}',
          cronExpression: '0 0 1 1 *',
          status: 1,
        })
        .returning({ id: infraJob.id });
      watchdogJobId = wdJob.id;

      const runPromise = jobScheduler.executeOnce(watchdogJobId, app.redis, { lockTtlMs: 120, timeoutMs: 2000 });
      await new Promise((r) => setTimeout(r, 170));
      // Lock would have expired at 120ms without watchdog renewal; second worker must still be blocked
      const overlapRes = await jobScheduler.executeOnce(watchdogJobId, app.redis, { lockTtlMs: 120, timeoutMs: 2000 });
      expect(overlapRes.status).toBe(1);
      expect(overlapRes.result).toContain('already running');
      const wdResult = await runPromise;
      expect(wdResult.status).toBe(0);
      expect(wdResult.result).toContain('Heartbeat OK');

      const [toJob] = await db
        .insert(infraJob)
        .values({
          name: `timeout_job_${suffix}`,
          handlerName: 'demoHeartbeat',
          handlerParam: '{"delayMs":500}',
          cronExpression: '0 0 1 1 *',
          status: 1,
        })
        .returning({ id: infraJob.id });
      timeoutJobId = toJob.id;
      const toResult = await jobScheduler.executeOnce(timeoutJobId, app.redis, { lockTtlMs: 500, timeoutMs: 80 });
      expect(toResult.status).toBe(1);
      expect(toResult.result).toContain('timed out');

      // 4. sys_dept data scope enforcement + dept tree Redis cache invalidation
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
        payload: { roleId: scopeRoleId, menuIds: [1, 13, 131, 132, 133] },
      });
      const scopedLogin = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: dept2Username, password: 'Password123' },
      });
      const scopedToken = scopedLogin.json().data.accessToken as string;

      const scopedDeptList = await app.inject({
        method: 'GET',
        url: '/admin-api/system/dept/list',
        headers: { Authorization: `Bearer ${scopedToken}` },
      });
      expect(scopedDeptList.statusCode).toBe(200);
      const visibleDeptIds = (scopedDeptList.json().data as Array<{ id: number }>).map((d) => d.id);
      expect(visibleDeptIds).toEqual([2]);

      const oosCreateDept = await app.inject({
        method: 'POST',
        url: '/admin-api/system/dept/create',
        headers: { Authorization: `Bearer ${scopedToken}` },
        payload: { parentId: 3, name: `OosDept_${suffix}`, sort: 1, status: 0 },
      });
      expect(oosCreateDept.statusCode).toBe(403);

      const rootCreateDept = await app.inject({
        method: 'POST',
        url: '/admin-api/system/dept/create',
        headers: { Authorization: `Bearer ${scopedToken}` },
        payload: { parentId: 0, name: `RootDept_${suffix}`, sort: 1, status: 0 },
      });
      expect(rootCreateDept.statusCode).toBe(403);

      const oosUpdateDept = await app.inject({
        method: 'PUT',
        url: '/admin-api/system/dept/update',
        headers: { Authorization: `Bearer ${scopedToken}` },
        payload: { id: 3, parentId: 1, name: `Hack_${suffix}`, sort: 1, status: 0 },
      });
      expect(oosUpdateDept.statusCode).toBe(403);

      const oosDeleteDept = await app.inject({
        method: 'DELETE',
        url: '/admin-api/system/dept/delete?id=3',
        headers: { Authorization: `Bearer ${scopedToken}` },
      });
      expect(oosDeleteDept.statusCode).toBe(403);

      // Populate dept cache via user/page, then create an in-scope child dept and verify cache invalidates
      await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/page?pageNo=1&pageSize=10',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(await app.redis.exists(redisKeys.deptTree(1))).toBe(1);

      const inScopeCreate = await app.inject({
        method: 'POST',
        url: '/admin-api/system/dept/create',
        headers: { Authorization: `Bearer ${scopedToken}` },
        payload: { parentId: 2, name: `InScopeDept_${suffix}`, sort: 9, status: 0 },
      });
      expect(inScopeCreate.statusCode).toBe(200);
      createdInScopeDeptId = inScopeCreate.json().data.id as number;
      expect(await app.redis.exists(redisKeys.deptTree(1))).toBe(0);
    } finally {
      if (uploadedFilePath) await getStorageDriver().remove(uploadedFilePath).catch(() => {});
      if (uploadedFileId) await db.delete(infraFile).where(eq(infraFile.id, uploadedFileId));
      if (watchdogJobId) {
        await db.delete(infraJobLog).where(eq(infraJobLog.jobId, watchdogJobId));
        await db.delete(infraJob).where(eq(infraJob.id, watchdogJobId));
      }
      if (timeoutJobId) {
        await db.delete(infraJobLog).where(eq(infraJobLog.jobId, timeoutJobId));
        await db.delete(infraJob).where(eq(infraJob.id, timeoutJobId));
      }
      if (createdInScopeDeptId) {
        await db.delete(sysDept).where(eq(sysDept.id, createdInScopeDeptId));
        await app.redis.del(redisKeys.deptTree(1));
      }
    }
  });

  it('persists codegen configs, exports valid PKZIP archives, resolves tenant by Host domain, and localizes errors via Accept-Language', async () => {
    let importedTableId = 0;
    let reimportedTableId = 0;
    let domainTenantId = 0;
    const customHost = `acme-${suffix}.example.com`;

    try {
      // 1. Codegen import -> detail -> update -> preview -> sync -> ZIP download -> delete -> re-import
      const importRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/codegen/import',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { tableNames: ['sys_post'] },
      });
      expect(importRes.statusCode).toBe(200);
      const importedIds = (importRes.json().data as { importedIds: number[] }).importedIds;
      expect(importedIds.length).toBe(1);
      importedTableId = importedIds[0];

      const detailRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/codegen/detail?id=${importedTableId}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json().data as {
        table: { id: number; businessName: string };
        columns: Array<{
          id: number;
          columnName: string;
          columnComment: string;
          tsType: 'string' | 'number' | 'boolean';
          nullable: boolean;
          htmlType: 'input' | 'textarea' | 'select' | 'radio' | 'switch' | 'datetime' | 'number';
          dictType: string;
          listOperation: boolean;
          listOperationCondition: '=' | 'LIKE' | '>=' | '<=';
          listOperationResult: boolean;
          createOperation: boolean;
          updateOperation: boolean;
        }>;
      };
      expect(detail.columns.length).toBeGreaterThan(0);

      const updatedColumns = detail.columns.map((c) =>
        c.columnName === 'status'
          ? { ...c, dictType: 'sys_common_status', htmlType: 'select' as const }
          : c
      );
      const updateRes = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/codegen/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          table: {
            id: importedTableId,
            tableComment: 'ERP岗位',
            moduleName: 'erp',
            businessName: 'post',
            className: 'ErpPost',
            author: 'tester',
            templateType: 'crud',
            isTenantScoped: true,
            remark: 'P2 test',
          },
          columns: updatedColumns.map(({ columnName: _cn, ...rest }) => rest),
        },
      });
      expect(updateRes.statusCode).toBe(200);

      const previewRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/codegen/preview?tableId=${importedTableId}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(previewRes.statusCode).toBe(200);
      const files = (previewRes.json().data as { files: Array<{ filename: string; content: string }> }).files;
      expect(files.length).toBe(6);
      const vueFile = files.find((f) => f.filename === 'frontend/src/views/erp/post/index.vue')!;
      expect(vueFile).toBeDefined();
      const reactFile = files.find((f) => f.filename === 'frontend-react/src/views/erp/post/index.tsx')!;
      expect(reactFile).toBeDefined();
      expect(reactFile.content).toContain('getAdminApiErpErpPostPage');
      expect(reactFile.content).toContain('ProTable');
      expect(vueFile.content).toContain('getAdminApiErpErpPostPage');
      expect(vueFile.content).toContain('DictSelect');
      expect(vueFile.content).toContain('DictTag');
      expect(vueFile.content).not.toContain('@/utils/request');

      const syncRes = await app.inject({
        method: 'POST',
        url: `/admin-api/infra/codegen/sync?id=${importedTableId}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(syncRes.statusCode).toBe(200);

      const zipRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/codegen/download?tableId=${importedTableId}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(zipRes.statusCode).toBe(200);
      expect(zipRes.headers['content-type']).toBe('application/zip');
      const zipBuf = zipRes.rawPayload;
      // Validate PKZIP local header magic and inflate first entry payload
      expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50);
      const compSize = zipBuf.readUInt32LE(18);
      const nameLen = zipBuf.readUInt16LE(26);
      const extraLen = zipBuf.readUInt16LE(28);
      const entryName = zipBuf.subarray(30, 30 + nameLen).toString('utf8');
      const entryData = inflateRawSync(zipBuf.subarray(30 + nameLen + extraLen, 30 + nameLen + extraLen + compSize)).toString('utf8');
      expect(entryName).toBe('backend/src/modules/erp/post/schema.ts');
      expect(entryData).toContain("pgTable('sys_post'");

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/admin-api/infra/codegen/delete?id=${importedTableId}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(delRes.statusCode).toBe(200);

      // Partial unique index allows re-importing soft-deleted table
      const reimportRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/codegen/import',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: { tableNames: ['sys_post'] },
      });
      expect(reimportRes.statusCode).toBe(200);
      reimportedTableId = (reimportRes.json().data as { importedIds: number[] }).importedIds[0] ?? 0;
      expect(reimportedTableId).toBeGreaterThan(0);

      // 2. Tenant domain Host resolution & cache invalidation
      const createTenantRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/tenant/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          name: `DomainTenant_${suffix}`,
          contactName: 'Admin',
          packageId: 1,
          domain: `HTTPS://${customHost.toUpperCase()}:8443/app`,
          accountCount: 10,
          status: 0,
          expireTime: '2035-01-01T00:00:00.000Z',
          adminUsername: `dadmin_${suffix}`,
          adminPassword: 'Password123',
        },
      });
      expect(createTenantRes.statusCode).toBe(200);
      domainTenantId = createTenantRes.json().data.id as number;

      const byDomainRes = await app.inject({
        method: 'GET',
        url: `/admin-api/system/tenant/get-id-by-domain?domain=${customHost}`,
      });
      expect(byDomainRes.statusCode).toBe(200);
      expect(byDomainRes.json().data.id).toBe(domainTenantId);
      expect(await app.redis.get(redisKeys.tenantDomain(customHost))).toBe(String(domainTenantId));

      // Login omitting tenant-id header; Host header must resolve to domainTenantId
      const hostLoginRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { host: `${customHost}:3000` },
        payload: { username: `dadmin_${suffix}`, password: 'Password123' },
      });
      expect(hostLoginRes.statusCode).toBe(200);
      const hostToken = hostLoginRes.json().data.accessToken as string;
      const hostJwt = JSON.parse(Buffer.from(hostToken.split('.')[1], 'base64url').toString('utf8')) as {
        tenantId: number;
      };
      expect(hostJwt.tenantId).toBe(domainTenantId);

      // 3. Backend Accept-Language localization
      const en401 = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/profile',
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      });
      expect(en401.statusCode).toBe(401);
      expect(en401.json().msg).toBe('Unauthorized or session expired');

      const zh401 = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/profile',
        headers: { 'accept-language': 'zh-CN,zh;q=0.9' },
      });
      expect(zh401.statusCode).toBe(401);
      expect(zh401.json().msg).toBe('未登录或登录已过期');
    } finally {
      const cgIds = [importedTableId, reimportedTableId].filter((id) => id > 0);
      if (cgIds.length > 0) {
        await db.delete(infraCodegenColumn).where(inArray(infraCodegenColumn.tableId, cgIds));
        await db.delete(infraCodegenTable).where(inArray(infraCodegenTable.id, cgIds));
      }
      if (domainTenantId) {
        await db.delete(sysUserRole).where(eq(sysUserRole.tenantId, domainTenantId));
        await db.delete(sysRoleMenu).where(eq(sysRoleMenu.tenantId, domainTenantId));
        await db.delete(sysUser).where(eq(sysUser.tenantId, domainTenantId));
        await db.delete(sysRole).where(eq(sysRole.tenantId, domainTenantId));
        await db.delete(sysDept).where(eq(sysDept.tenantId, domainTenantId));
        await db.delete(sysTenant).where(eq(sysTenant.id, domainTenantId));
        await app.redis.del(redisKeys.tenantDomain(customHost), redisKeys.tenantUsers(domainTenantId));
      }
    }
  });

  it('enforces RFC 6238 TOTP 2FA with replay protection and signed webhook message dispatch with log retention', async () => {
    const totpUsername = `totp_u_${suffix}`;
    const webhookSecret = `whsec_${suffix}`;
    const channelCode = `wh_chan_${suffix}`;
    const templateCode = `wh_tpl_${suffix}`;

    let totpUserId = 0;
    let msgChannelId = 0;
    let msgTemplateId = 0;
    let msgLogId = 0;
    let cleanupJobId = 0;
    let mockServer: Server | null = null;
    let lastWebhookSig = '';
    let lastWebhookBody = '';

    try {
      // Spin up local loopback server simulating a Webhook receiver
      mockServer = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          if (req.method === 'POST' && req.url === '/webhook') {
            lastWebhookBody = rawBody;
            lastWebhookSig = String(req.headers['x-ruoyi-signature'] ?? '');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            return;
          }
          res.writeHead(404);
          res.end('not found');
        });
      });

      const baseUrl = await new Promise<string>((resolve) => {
        mockServer!.listen(0, '127.0.0.1', () => {
          const addr = mockServer!.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          resolve(`http://127.0.0.1:${port}`);
        });
      });

      // 1. Create dedicated user for TOTP 2FA flow
      const createUserRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          username: totpUsername,
          password: 'Password123',
          nickname: 'TOTP Tester',
          deptId: 1,
          status: 0,
          roleIds: [2],
        },
      });
      expect(createUserRes.statusCode).toBe(200);
      totpUserId = createUserRes.json().data.id as number;

      const userLogin1 = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: totpUsername, password: 'Password123' },
      });
      expect(userLogin1.statusCode).toBe(200);
      const userToken = userLogin1.json().data.accessToken as string;

      // Setup TOTP
      const setupRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/profile/totp/setup',
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(setupRes.statusCode).toBe(200);
      const { secret, otpauthUrl } = setupRes.json().data as { secret: string; otpauthUrl: string };
      expect(secret.length).toBeGreaterThanOrEqual(24);
      expect(otpauthUrl).toContain('otpauth://totp/');
      const redisTemp = await app.redis.get(redisKeys.totpSetup(totpUserId));
      expect(redisTemp?.startsWith('v1:')).toBe(true);
      expect(redisTemp).not.toContain(secret);

      // Invalid 6-digit code rejected
      const badEnable = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/profile/totp/enable',
        headers: { Authorization: `Bearer ${userToken}` },
        payload: { code: '000000' },
      });
      expect(badEnable.json().code).toBe(400);

      // Enable with previous time-step (-30s, inside ±1 window) so current step stays free for login
      const nowMs = Date.now();
      const enableCode = generateTotpCode(secret, nowMs - 30_000);
      const enableRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/profile/totp/enable',
        headers: { Authorization: `Bearer ${userToken}` },
        payload: { code: enableCode },
      });
      expect(enableRes.statusCode).toBe(200);
      expect(enableRes.json().code).toBe(0);

      const [dbUserAfterEnable] = await db.select().from(sysUser).where(eq(sysUser.id, totpUserId));
      expect(dbUserAfterEnable.totpEnabled).toBe(true);
      expect(dbUserAfterEnable.totpSecret.startsWith('v1:')).toBe(true);
      expect(dbUserAfterEnable.totpSecret).not.toContain(secret);

      // Verify operate log redacted TOTP verification code
      const [totpAudit] = await db
        .select()
        .from(infraOperateLog)
        .where(
          and(
            eq(infraOperateLog.userId, totpUserId),
            eq(infraOperateLog.url, '/admin-api/system/user/profile/totp/enable')
          )
        )
        .orderBy(desc(infraOperateLog.id))
        .limit(1);
      expect(totpAudit?.detail).not.toContain(enableCode);

      // Login without totpCode returns 1002000007
      const loginNeedTotp = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: totpUsername, password: 'Password123' },
      });
      expect(loginNeedTotp.json().code).toBe(1002000007);

      // Login with wrong totpCode returns 1002000008
      const loginBadTotp = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: totpUsername, password: 'Password123', totpCode: '999999' },
      });
      expect(loginBadTotp.json().code).toBe(1002000008);

      // Login with valid current-step TOTP code succeeds
      const loginCode = generateTotpCode(secret, nowMs);
      const loginOkTotp = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: totpUsername, password: 'Password123', totpCode: loginCode },
      });
      expect(loginOkTotp.json().code).toBe(0);
      expect(loginOkTotp.json().data.accessToken).toBeTruthy();

      // Immediate replay of same TOTP code is blocked with 1002000008
      const loginReplay = await app.inject({
        method: 'POST',
        url: '/admin-api/system/auth/login',
        headers: { 'tenant-id': '1' },
        payload: { username: totpUsername, password: 'Password123', totpCode: loginCode },
      });
      expect(loginReplay.json().code).toBe(1002000008);

      // Disable TOTP using next time-step (+30s, inside ±1 window)
      const disableCode = generateTotpCode(secret, nowMs + 30_000);
      const disableRes = await app.inject({
        method: 'POST',
        url: '/admin-api/system/user/profile/totp/disable',
        headers: { Authorization: `Bearer ${userToken}` },
        payload: { password: 'Password123', code: disableCode },
      });
      expect(disableRes.json().code).toBe(0);

      const profileAfterDisable = await app.inject({
        method: 'GET',
        url: '/admin-api/system/user/profile',
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(profileAfterDisable.json().data.totpEnabled).toBe(false);

      // 2. Unified message channel CRUD, platform-admin guard, secret masking & preservation, signed webhook dispatch, and log retention
      const nonAdminCreateChan = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/message/channel/create',
        headers: { Authorization: `Bearer ${userToken}` },
        payload: {
          code: channelCode,
          name: 'Unauthorized Channel',
          channelType: 'webhook',
          provider: 'webhook',
          configJson: JSON.stringify({ url: `${baseUrl}/webhook` }),
        },
      });
      expect(nonAdminCreateChan.statusCode).toBe(403);

      const createChanRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/message/channel/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          code: channelCode,
          name: 'Loopback Webhook',
          channelType: 'webhook',
          provider: 'webhook',
          configJson: JSON.stringify({ url: `${baseUrl}/webhook`, secret: webhookSecret }),
          status: 0,
        },
      });
      expect(createChanRes.statusCode).toBe(200);
      msgChannelId = createChanRes.json().data.id as number;

      const chanPageRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/message/channel/page?code=${channelCode}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const chanRow = (chanPageRes.json().data.list as Array<{ id: number; hasConfig: boolean; configJson: string }>)[0];
      expect(chanRow.hasConfig).toBe(true);
      expect(chanRow.configJson).toBe('******');

      // Blank configJson on update preserves existing sealed webhook secret
      const updateChanRes = await app.inject({
        method: 'PUT',
        url: '/admin-api/infra/message/channel/update',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          id: msgChannelId,
          name: 'Loopback Webhook Updated',
          channelType: 'webhook',
          provider: 'webhook',
          status: 0,
        },
      });
      expect(updateChanRes.statusCode).toBe(200);

      const createTplRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/message/template/create',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          code: templateCode,
          name: 'Service Alert',
          channelCode,
          subject: 'Alert ${env}',
          content: 'Service ${svc} reported an event',
          status: 0,
        },
      });
      expect(createTplRes.statusCode).toBe(200);
      msgTemplateId = createTplRes.json().data.id as number;

      // Missing required parameter rejected
      const missingParamRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/message/send',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          templateCode,
          recipient: 'ops@example.com',
          params: { env: 'prod' },
        },
      });
      expect(missingParamRes.json().code).toBe(400);

      // Valid send dispatches signed webhook and writes infra_msg_log
      const sendRes = await app.inject({
        method: 'POST',
        url: '/admin-api/infra/message/send',
        headers: { Authorization: `Bearer ${adminToken}` },
        payload: {
          templateCode,
          recipient: 'ops@example.com',
          params: { env: 'prod', svc: 'gateway' },
        },
      });
      expect(sendRes.statusCode).toBe(200);
      const sendData = sendRes.json().data as { logId: number; status: number; subject: string; content: string };
      expect(sendData.status).toBe(0);
      expect(sendData.subject).toBe('Alert prod');
      expect(sendData.content).toBe('Service gateway reported an event');
      msgLogId = sendData.logId;

      const expectedSig = `sha256=${createHmac('sha256', webhookSecret).update(lastWebhookBody).digest('hex')}`;
      expect(lastWebhookSig).toBe(expectedSig);

      const logPageRes = await app.inject({
        method: 'GET',
        url: `/admin-api/infra/message/log/page?templateCode=${templateCode}`,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(logPageRes.statusCode).toBe(200);
      expect((logPageRes.json().data.list as Array<{ id: number }>).some((row) => row.id === msgLogId)).toBe(true);

      // Verify cleanExpiredLogs removes aged infra_msg_log rows
      const oldDate = new Date(Date.now() - 45 * 86400 * 1000);
      await db.update(infraMsgLog).set({ createTime: oldDate }).where(eq(infraMsgLog.id, msgLogId));
      const [jobRow] = await db
        .insert(infraJob)
        .values({
          name: `CleanMsgLog_${suffix}`,
          handlerName: 'cleanExpiredLogs',
          handlerParam: '{"retentionDays":30}',
          cronExpression: '0 0 3 * * *',
          status: 1,
        })
        .returning({ id: infraJob.id });
      cleanupJobId = jobRow.id;
      const jobRun = await jobScheduler.executeOnce(cleanupJobId, app.redis);
      expect(jobRun.status).toBe(0);
      expect(jobRun.result).toContain('message logs');
      const remainingMsgLog = await db.select({ id: infraMsgLog.id }).from(infraMsgLog).where(eq(infraMsgLog.id, msgLogId));
      expect(remainingMsgLog.length).toBe(0);
    } finally {
      if (mockServer) {
        await new Promise<void>((resolve) => mockServer!.close(() => resolve()));
      }
      if (cleanupJobId) {
        await db.delete(infraJobLog).where(eq(infraJobLog.jobId, cleanupJobId));
        await db.delete(infraJob).where(eq(infraJob.id, cleanupJobId));
      }
      if (msgLogId) await db.delete(infraMsgLog).where(eq(infraMsgLog.id, msgLogId));
      if (msgTemplateId) await db.delete(infraMsgTemplate).where(eq(infraMsgTemplate.id, msgTemplateId));
      if (msgChannelId) await db.delete(infraMsgChannel).where(eq(infraMsgChannel.id, msgChannelId));
      if (totpUserId) {
        await db.delete(sysUserRole).where(eq(sysUserRole.userId, totpUserId));
        await db.delete(infraOperateLog).where(eq(infraOperateLog.userId, totpUserId));
        await db.delete(infraLoginLog).where(eq(infraLoginLog.userId, totpUserId));
        await db.delete(sysUser).where(eq(sysUser.id, totpUserId));
        await app.redis.del(redisKeys.totpSetup(totpUserId));
      }
    }
  });
});
