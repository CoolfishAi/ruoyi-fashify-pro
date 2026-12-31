import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '@/app';

describe('P1-P3 Infra: Dict, Storage, Excel, Jobs, Notify SSE, Monitor, Codegen & Audit', () => {
  let app: FastifyInstance;
  let adminToken = '';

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
    await app.close();
  });

  it('Dictionary data returns cached items by dictType', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/admin-api/system/dict/data/list-by-type?dictType=sys_common_status',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const items = res.json().data;
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items.some((d: { label: string }) => d.label === '正常')).toBe(true);
  });

  it('Excel export streams valid xlsx binary', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/admin-api/system/user/export',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    // XLSX is a ZIP archive starting with PK\x03\x04
    expect(res.rawPayload[0]).toBe(0x50);
    expect(res.rawPayload[1]).toBe(0x4b);
  });

  it('File storage uploads, serves content, lists, and soft deletes', async () => {
    const boundary = '----TestBoundary12345';
    const content = 'Hello RuoYi Fastify Pro File Storage!';
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="hello.txt"',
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
    const file = uploadRes.json().data;
    expect(file.id).toBeGreaterThan(0);
    expect(file.url).toContain('/admin-api/infra/file/content/');

    const fetchRes = await app.inject({ method: 'GET', url: file.url });
    expect(fetchRes.statusCode).toBe(200);
    expect(fetchRes.body).toBe(content);
    expect(fetchRes.headers['x-content-type-options']).toBe('nosniff');
    expect(fetchRes.headers['content-security-policy']).toContain('sandbox');

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/admin-api/infra/file/delete?id=${file.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    // Deleted file is no longer served
    const afterDelFetch = await app.inject({ method: 'GET', url: file.url });
    expect(afterDelFetch.statusCode).toBe(404);
  });

  it('Job manual trigger runs handler and logs execution', async () => {
    const triggerRes = await app.inject({
      method: 'POST',
      url: '/admin-api/infra/job/trigger',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: 1 },
    });
    expect(triggerRes.statusCode).toBe(200);
    expect(triggerRes.json().data.status).toBe(0);
    expect(triggerRes.json().data.result).toContain('Heartbeat OK');

    const logRes = await app.inject({
      method: 'GET',
      url: '/admin-api/infra/job/log/page?jobId=1&pageNo=1&pageSize=5',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(logRes.statusCode).toBe(200);
    expect(logRes.json().data.total).toBeGreaterThanOrEqual(1);
  });

  it('Notify inbox supports send, unread-count, mark-read, and one-time SSE ticket', async () => {
    const sendRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/notify/send',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { userId: 1, title: '测试通知', content: '站内信测试内容' },
    });
    expect(sendRes.statusCode).toBe(200);
    const msgId = sendRes.json().data.id;

    const unreadRes = await app.inject({
      method: 'GET',
      url: '/admin-api/system/notify/unread-count',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(unreadRes.json().data).toBeGreaterThanOrEqual(1);

    const readRes = await app.inject({
      method: 'PUT',
      url: '/admin-api/system/notify/mark-read',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { id: msgId },
    });
    expect(readRes.statusCode).toBe(200);

    const ticketRes = await app.inject({
      method: 'POST',
      url: '/admin-api/system/notify/sse-ticket',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(ticketRes.statusCode).toBe(200);
    expect(ticketRes.json().data.ticket).toBeTruthy();
  });

  it('Monitor health, overview, server, redis, codegen, and operate log all respond cleanly', async () => {
    const [health, overview, server, redis, tables, preview, opLogs] = await Promise.all([
      app.inject({ method: 'GET', url: '/admin-api/infra/monitor/health' }),
      app.inject({ method: 'GET', url: '/admin-api/infra/monitor/overview', headers: { Authorization: `Bearer ${adminToken}` } }),
      app.inject({ method: 'GET', url: '/admin-api/infra/monitor/server', headers: { Authorization: `Bearer ${adminToken}` } }),
      app.inject({ method: 'GET', url: '/admin-api/infra/monitor/redis', headers: { Authorization: `Bearer ${adminToken}` } }),
      app.inject({ method: 'GET', url: '/admin-api/infra/codegen/tables', headers: { Authorization: `Bearer ${adminToken}` } }),
      app.inject({ method: 'GET', url: '/admin-api/infra/codegen/preview?tableName=sys_post', headers: { Authorization: `Bearer ${adminToken}` } }),
      app.inject({ method: 'GET', url: '/admin-api/infra/log/page?pageNo=1&pageSize=10', headers: { Authorization: `Bearer ${adminToken}` } }),
    ]);

    expect(health.json().data.status).toBe('ok');
    expect(health.json().data.postgres.ok).toBe(true);
    expect(health.json().data.redis.ok).toBe(true);
    expect(overview.json().data.counts.users).toBeGreaterThanOrEqual(1);
    expect(overview.json().data.trend.length).toBe(7);
    expect(server.json().data.nodeVersion).toContain('v');
    expect(redis.json().data.version).toBeTruthy();
    expect(tables.json().data.some((t: { tableName: string }) => t.tableName === 'sys_post')).toBe(true);
    expect(preview.json().data.files.length).toBe(4);
    expect(opLogs.json().data.total).toBeGreaterThanOrEqual(1);
  });
});
