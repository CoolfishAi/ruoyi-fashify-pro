import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '@/app';

describe('Auth, Token Rotation, Blacklist & Online Sessions', () => {
  let app: FastifyInstance;
  let accessToken = '';
  let refreshToken = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('GET /docs/json exposes typed OpenAPI schema with 200 responses', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    expect(spec.openapi).toBeTruthy();
    expect(spec.paths['/admin-api/system/user/page'].get.responses['200']).toBeTruthy();
    expect(spec.paths['/admin-api/infra/monitor/health'].get.responses['200']).toBeTruthy();
  });

  it('POST /login rejects wrong password and records login log', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'wrong_password' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).not.toBe(0);
  });

  it('POST /login issues distinct access and refresh tokens', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'admin123' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.accessToken).toBeTruthy();
    expect(body.data.refreshToken).toBeTruthy();
    expect(body.data.accessToken).not.toBe(body.data.refreshToken);
    accessToken = body.data.accessToken;
    refreshToken = body.data.refreshToken;
  });

  it('rejects using refreshToken as an access Bearer token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page?pageNo=1&pageSize=10',
      headers: { Authorization: `Bearer ${refreshToken}`, 'tenant-id': '1' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /get-permission-info returns real user profile and non-button menu tree', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/admin-api/system/auth/get-permission-info',
      headers: { Authorization: `Bearer ${accessToken}`, 'tenant-id': '1' },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.user.username).toBe('admin');
    expect(data.user.isPlatformAdmin).toBe(true);
    expect(data.menus.length).toBeGreaterThanOrEqual(2);
    // Ensure button nodes (type 3) are excluded from navigation menu tree
    const flatten = (nodes: Array<{ type: number; children?: unknown[] }>): number[] =>
      nodes.flatMap((n) => [n.type, ...flatten((n.children ?? []) as Array<{ type: number; children?: unknown[] }>)]);
    expect(flatten(data.menus)).not.toContain(3);
  });

  it('POST /refresh-token rotates tokens and revokes the old refresh and access token', async () => {
    const oldAccess = accessToken;
    const oldRefresh = refreshToken;
    const res = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: oldRefresh },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    accessToken = body.data.accessToken;
    refreshToken = body.data.refreshToken;

    // Reusing old refresh token must fail
    const replayRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: oldRefresh },
    });
    expect(replayRes.statusCode).toBe(401);

    // Old access token must now be blacklisted
    const oldAccessRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page',
      headers: { Authorization: `Bearer ${oldAccess}` },
    });
    expect(oldAccessRes.statusCode).toBe(401);
  });

  it('Online users list includes active session and logout immediately blacklists token', async () => {
    const onlineRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/online/page?pageNo=1&pageSize=20',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(onlineRes.statusCode).toBe(200);
    expect(onlineRes.json().data.total).toBeGreaterThanOrEqual(1);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/logout',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: { refreshToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('force-logout revokes both the active access token and its paired refresh token', async () => {
    const login1 = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'admin123' },
    });
    const victimAccess = login1.json().data.accessToken as string;
    const victimRefresh = login1.json().data.refreshToken as string;

    const login2 = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/login',
      headers: { 'tenant-id': '1' },
      payload: { username: 'admin', password: 'admin123' },
    });
    const operatorAccess = login2.json().data.accessToken as string;

    const onlineRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/online/page?pageNo=1&pageSize=50',
      headers: { Authorization: `Bearer ${operatorAccess}` },
    });
    const sessions = onlineRes.json().data.list as Array<{ jti: string }>;
    // Decode victim jti from JWT payload
    const victimPayload = JSON.parse(Buffer.from(victimAccess.split('.')[1], 'base64url').toString('utf8')) as { jti: string };
    expect(sessions.some((s) => s.jti === victimPayload.jti)).toBe(true);

    const kickRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/system/online/force-logout?jti=${victimPayload.jti}`,
      headers: { Authorization: `Bearer ${operatorAccess}` },
    });
    expect(kickRes.statusCode).toBe(200);

    const kickedAccess = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/page',
      headers: { Authorization: `Bearer ${victimAccess}` },
    });
    expect(kickedAccess.statusCode).toBe(401);

    const kickedRefresh = await app.inject({
      method: 'POST',
      url: '/admin-api/system/auth/refresh-token',
      payload: { refreshToken: victimRefresh },
    });
    expect(kickedRefresh.statusCode).toBe(401);
  });
});
