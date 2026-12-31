import { count, desc, eq, ilike } from 'drizzle-orm';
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
import { getStorageDriver } from '@/framework/storage';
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

      return pageResult(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          path: r.path,
          url: r.url,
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
      preHandler: [authenticate],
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

      const buffer = await part.toBuffer();
      const folder = request.query.folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
      const driver = getStorageDriver();
      const stored = await driver.save({
        buffer,
        originalName: part.filename,
        mimeType: part.mimetype,
        folder,
      });

      const tenantId = getCurrentTenantId();
      const [created] = await db
        .insert(infraFile)
        .values({
          name: part.filename.slice(0, 255),
          path: stored.path,
          url: stored.url,
          mimeType: part.mimetype.slice(0, 128),
          size: buffer.length,
          storage: stored.storage,
          folder,
          tenantId,
          ...auditCreateFields(),
        })
        .returning();

      return ok({
        id: created.id,
        name: created.name,
        path: created.path,
        url: created.url,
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
      schema: { tags: ['文件空间'] },
    },
    async (request, reply) => {
      const rawPath = (request.params as { '*': string })['*'];
      if (!rawPath || rawPath.includes('..')) {
        throw new BizError(400, '无效文件路径', 400);
      }

      const [meta] = await db
        .select({ mimeType: infraFile.mimeType, name: infraFile.name })
        .from(infraFile)
        .where(eq(infraFile.path, rawPath))
        .limit(1);

      const driver = getStorageDriver();
      const fileData = await driver.read(rawPath);
      if (!fileData) {
        return reply.status(404).send({ code: 404, data: null, msg: '文件不存在' });
      }

      reply
        .header('Content-Type', meta?.mimeType ?? fileData.contentType ?? 'application/octet-stream')
        .header('Cache-Control', 'public, max-age=86400');
      return reply.send(fileData.buffer);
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
