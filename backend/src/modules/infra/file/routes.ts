import { and, count, desc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  escapeLike,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { ok, pageResult } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, okSchema, pageSchema, toIso } from '@/framework/response/schemas';
import { authenticate, requirePermission } from '@/framework/security/auth';
import {
  getStorageDriver,
  signFileContentUrl,
  verifyFileContentSignature,
} from '@/framework/storage';
import { infraFile } from './schema';

const fileItemSchema = z.object({
  id: z.number(),
  name: z.string(),
  path: z.string(),
  url: z.string(),
  mimeType: z.string(),
  size: z.number(),
  storage: z.string(),
  folder: z.string(),
  creator: z.string(),
  createTime: z.string(),
});

export const fileRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/page',
    {
      preHandler: [requirePermission('infra:file:query')],
      schema: {
        tags: ['文件空间'],
        querystring: z.object({
          pageNo: z.coerce.number().int().min(1).default(1),
          pageSize: z.coerce.number().int().min(1).max(100).default(12),
          name: z.string().optional(),
          folder: z.string().optional(),
          mimePrefix: z.string().optional(),
        }),
        response: { 200: pageSchema(fileItemSchema) },
      },
    },
    async (request) => {
      const { pageNo, pageSize, name, folder, mimePrefix } = request.query;
      const whereClause = tenantWhere(
        infraFile,
        name ? ilike(infraFile.name, `%${escapeLike(name)}%`) : undefined,
        folder && folder !== 'all' ? eq(infraFile.folder, folder) : undefined,
        mimePrefix ? ilike(infraFile.mimeType, `${escapeLike(mimePrefix)}%`) : undefined
      );
      const [{ total }] = await db.select({ total: count() }).from(infraFile).where(whereClause);
      const rows = await db
        .select()
        .from(infraFile)
        .where(whereClause)
        .orderBy(desc(infraFile.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize);

      const tenantId = getCurrentTenantId();
      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          path: r.path,
          url: signFileContentUrl(r.url, tenantId),
          mimeType: r.mimeType,
          size: r.size,
          storage: r.storage,
          folder: r.folder,
          creator: r.creator,
          createTime: toIso(r.createTime),
        })),
        total
      );
    }
  );

  app.get(
    '/folders',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['文件空间'],
        response: { 200: okSchema(z.array(z.string())) },
      },
    },
    async () => {
      const rows = await db
        .selectDistinct({ folder: infraFile.folder })
        .from(infraFile)
        .where(tenantWhere(infraFile));
      const defaults = ['default', 'avatar', 'document', 'image'];
      const merged = [...new Set([...defaults, ...rows.map((r) => r.folder)])];
      return ok(merged);
    }
  );

  app.post(
    '/upload',
    {
      preHandler: [requirePermission('infra:file:create')],
      schema: {
        tags: ['文件空间'],
        querystring: z.object({
          folder: z.string().max(64).default('default'),
        }),
        response: { 200: okSchema(fileItemSchema) },
      },
    },
    async (request) => {
      const part = await request.file();
      if (!part) throw new BizError(400, '请选择要上传的文件');

      const folder = request.query.folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
      const driver = getStorageDriver();
      const stored = await driver.saveStream({
        stream: part.file,
        originalName: part.filename,
        mimeType: part.mimetype,
        folder,
      });

      if (part.file.truncated) {
        await driver.remove(stored.path).catch(() => {});
        throw new BizError(413, '文件大小超过上传限制', 413);
      }

      const tenantId = getCurrentTenantId();
      let created: typeof infraFile.$inferSelect;
      try {
        [created] = await db
          .insert(infraFile)
          .values({
            name: part.filename.slice(0, 255),
            path: stored.path,
            url: stored.url,
            mimeType: part.mimetype.slice(0, 128),
            size: stored.size,
            storage: stored.storage,
            folder,
            tenantId,
            ...auditCreateFields(),
          })
          .returning();
      } catch (err) {
        await driver.remove(stored.path).catch(() => {});
        throw err;
      }

      return ok({
        id: created.id,
        name: created.name,
        path: created.path,
        url: signFileContentUrl(created.url, tenantId),
        mimeType: created.mimeType,
        size: created.size,
        storage: created.storage,
        folder: created.folder,
        creator: created.creator,
        createTime: toIso(created.createTime),
      });
    }
  );

  app.get(
    '/content/*',
    {
      schema: { hide: true },
    },
    async (request, reply) => {
      const rawPath = (request.params as { '*': string })['*'];
      if (!rawPath || rawPath.includes('..')) {
        throw new BizError(400, '无效文件路径', 400);
      }

      let effectiveTenantId: number;
      if (request.headers.authorization) {
        await authenticate(request, reply);
        effectiveTenantId = request.authUser!.tenantId;
      } else {
        const q = (request.query ?? {}) as { tid?: string; exp?: string; sig?: string };
        const tid = Number(q.tid);
        const exp = Number(q.exp);
        const sig = typeof q.sig === 'string' ? q.sig : '';
        if (!verifyFileContentSignature(rawPath, tid, exp, sig)) {
          return reply.status(401).send({ code: 401, data: null, msg: '未授权访问该文件' });
        }
        effectiveTenantId = tid;
      }

      const [meta] = await db
        .select({ mimeType: infraFile.mimeType, name: infraFile.name })
        .from(infraFile)
        .where(
          and(
            eq(infraFile.path, rawPath),
            eq(infraFile.tenantId, effectiveTenantId),
            eq(infraFile.deleted, false)
          )
        )
        .limit(1);
      if (!meta) {
        return reply.status(404).send({ code: 404, data: null, msg: '文件不存在' });
      }

      const driver = getStorageDriver();
      const fileStat = await driver.stat(rawPath);
      if (!fileStat) {
        return reply.status(404).send({ code: 404, data: null, msg: '文件不存在' });
      }

      const contentType = meta.mimeType || fileStat.contentType || 'application/octet-stream';
      const lowerMime = contentType.toLowerCase();
      const isActiveScriptable =
        lowerMime.includes('html') ||
        lowerMime.includes('svg') ||
        lowerMime.includes('javascript') ||
        lowerMime.includes('ecmascript') ||
        lowerMime.includes('xml');

      reply
        .header('Content-Type', isActiveScriptable ? 'application/octet-stream' : contentType)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Cache-Control', 'private, max-age=3600');
      if (fileStat.etag) {
        reply.header('ETag', fileStat.etag);
        const ifNoneMatch = request.headers['if-none-match'];
        if (typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === fileStat.etag) {
          return reply.status(304).send();
        }
      }
      if (isActiveScriptable) {
        const asciiFallback =
          meta.name
            .replace(/[^\x20-\x7E]/g, '_')
            .replace(/["\\;]/g, '_')
            .trim() || 'download';
        const encoded = encodeURIComponent(meta.name);
        reply.header(
          'Content-Disposition',
          `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`
        );
      } else {
        reply.header('Accept-Ranges', 'bytes');
        const rawRange = request.headers.range;
        if (typeof rawRange === 'string' && fileStat.size > 0) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(rawRange.trim());
          let start = -1;
          let end = -1;
          if (match && (match[1] || match[2])) {
            if (!match[1]) {
              const suffix = Number(match[2]);
              if (Number.isInteger(suffix) && suffix > 0) {
                start = Math.max(0, fileStat.size - suffix);
                end = fileStat.size - 1;
              }
            } else {
              start = Number(match[1]);
              end = match[2] ? Math.min(Number(match[2]), fileStat.size - 1) : fileStat.size - 1;
            }
          }
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= fileStat.size || end < start) {
            return reply.status(416).header('Content-Range', `bytes */${fileStat.size}`).send();
          }
          const partial = await driver.readStream(rawPath, { start, end });
          if (!partial) {
            return reply.status(404).send({ code: 404, data: null, msg: '文件不存在' });
          }
          return reply
            .status(206)
            .header('Content-Range', `bytes ${start}-${end}/${fileStat.size}`)
            .header('Content-Length', String(end - start + 1))
            .send(partial.stream);
        }
      }

      const fileStream = await driver.readStream(rawPath);
      if (!fileStream) {
        return reply.status(404).send({ code: 404, data: null, msg: '文件不存在' });
      }
      reply.header('Content-Length', String(fileStat.size));
      return reply.send(fileStream.stream);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('infra:file:delete')],
      schema: {
        tags: ['文件空间'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const deleted = await db
        .update(infraFile)
        .set(softDeleteValues())
        .where(tenantWhere(infraFile, eq(infraFile.id, request.query.id)))
        .returning({ path: infraFile.path });
      if (deleted.length === 0) throw new BizError(404, '文件不存在', 404);
      await getStorageDriver().remove(deleted[0].path);
      return ok(true);
    }
  );
};
