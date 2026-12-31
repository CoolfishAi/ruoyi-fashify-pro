import { and, asc, eq, ilike } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  notDeletedWhere,
  softDeleteValues,
} from '@/framework/database/tenant-repository';
import { ok } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema } from '@/framework/response/schemas';
import { requirePermission, requirePlatformAdmin } from '@/framework/security/auth';
import { redisKeys } from '@/framework/security/constants';
import { invalidateByPattern } from '@/framework/security/session';
import { buildTree } from '@/framework/utils/tree';
import { sysMenu } from './schema';

const menuNodeBaseSchema = z.object({
  id: z.number(),
  parentId: z.number(),
  name: z.string(),
  permission: z.string(),
  type: z.number(),
  sort: z.number(),
  path: z.string(),
  component: z.string(),
  icon: z.string(),
  visible: z.boolean(),
  keepAlive: z.boolean(),
  status: z.number(),
});

export type MenuTreeNode = z.infer<typeof menuNodeBaseSchema> & {
  children?: MenuTreeNode[];
};

export const menuNodeSchema: z.ZodType<MenuTreeNode> = menuNodeBaseSchema
  .extend({
    children: z.lazy(() => menuNodeSchema.array()).optional(),
  })
  .describe('MenuTreeNode');

async function wouldCreateMenuCycle(id: number, nextParentId: number): Promise<boolean> {
  if (nextParentId === 0) return false;
  if (id === nextParentId) return true;
  const rows = await db
    .select({ id: sysMenu.id, parentId: sysMenu.parentId })
    .from(sysMenu)
    .where(eq(sysMenu.deleted, false));
  const parentMap = new Map(rows.map((r) => [r.id, r.parentId]));
  let cur: number | undefined = nextParentId;
  const visited = new Set<number>([id]);
  while (cur && cur !== 0) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = parentMap.get(cur);
  }
  return false;
}

export const menuRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/list',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:menu:query')],
      schema: {
        tags: ['菜单管理'],
        querystring: z.object({
          name: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: okSchema(z.array(menuNodeSchema)) },
      },
    },
    async (request) => {
      const { name, status } = request.query;
      const rows = await db
        .select()
        .from(sysMenu)
        .where(
          notDeletedWhere(
            sysMenu,
            name ? ilike(sysMenu.name, `%${escapeLike(name)}%`) : undefined,
            status !== undefined ? eq(sysMenu.status, status) : undefined
          )
        )
        .orderBy(asc(sysMenu.sort), asc(sysMenu.id));

      const dtos = rows.map((m) => ({
        id: m.id,
        parentId: m.parentId,
        name: m.name,
        permission: m.permission,
        type: m.type,
        sort: m.sort,
        path: m.path,
        component: m.component,
        icon: m.icon,
        visible: m.visible,
        keepAlive: m.keepAlive,
        status: m.status,
      }));
      return ok(buildTree(dtos));
    }
  );

  app.get(
    '/simple-list',
    {
      preHandler: [requirePermission('system:role:query')],
      schema: {
        tags: ['菜单管理'],
        response: {
          200: okSchema(
            z.array(
              z.object({
                id: z.number(),
                parentId: z.number(),
                name: z.string(),
                type: z.number(),
              })
            )
          ),
        },
      },
    },
    async (request) => {
      const rows = await db
        .select({ id: sysMenu.id, parentId: sysMenu.parentId, name: sysMenu.name, type: sysMenu.type })
        .from(sysMenu)
        .where(and(eq(sysMenu.deleted, false), eq(sysMenu.status, 0)))
        .orderBy(asc(sysMenu.sort), asc(sysMenu.id));

      const allowed = request.authUser?.allowedMenuIds;
      if (allowed) {
        const set = new Set(allowed);
        return ok(rows.filter((r) => set.has(r.id)));
      }
      return ok(rows);
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:menu:create')],
      schema: {
        tags: ['菜单管理'],
        body: z.object({
          parentId: z.number().int().min(0).default(0),
          name: z.string().min(1).max(64),
          permission: z.string().max(128).default(''),
          type: z.number().int().min(1).max(3).default(2),
          sort: z.number().int().default(0),
          path: z.string().max(255).default(''),
          component: z.string().max(255).default(''),
          icon: z.string().max(64).default(''),
          visible: z.boolean().default(true),
          keepAlive: z.boolean().default(true),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const [created] = await db
        .insert(sysMenu)
        .values({ ...request.body, ...auditCreateFields() })
        .returning({ id: sysMenu.id });
      await invalidateByPattern(app.redis, redisKeys.permAllPattern());
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:menu:update')],
      schema: {
        tags: ['菜单管理'],
        body: z.object({
          id: z.number().int().positive(),
          parentId: z.number().int().min(0).default(0),
          name: z.string().min(1).max(64),
          permission: z.string().max(128).default(''),
          type: z.number().int().min(1).max(3).default(2),
          sort: z.number().int().default(0),
          path: z.string().max(255).default(''),
          component: z.string().max(255).default(''),
          icon: z.string().max(64).default(''),
          visible: z.boolean().default(true),
          keepAlive: z.boolean().default(true),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id, ...body } = request.body;
      if (await wouldCreateMenuCycle(id, body.parentId)) {
        throw new BizError(400, '上级菜单不能选择自己或下级菜单');
      }
      const updated = await db
        .update(sysMenu)
        .set({ ...body, ...auditUpdateFields() })
        .where(notDeletedWhere(sysMenu, eq(sysMenu.id, id)))
        .returning({ id: sysMenu.id });
      if (updated.length === 0) throw new BizError(404, '菜单不存在', 404);
      await invalidateByPattern(app.redis, redisKeys.permAllPattern());
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePlatformAdmin(), requirePermission('system:menu:delete')],
      schema: {
        tags: ['菜单管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const { id } = request.query;
      const children = await db
        .select({ id: sysMenu.id })
        .from(sysMenu)
        .where(and(eq(sysMenu.parentId, id), eq(sysMenu.deleted, false)))
        .limit(1);
      if (children.length > 0) {
        throw new BizError(400, '存在子菜单，请先删除子菜单');
      }

      const deleted = await db
        .update(sysMenu)
        .set(softDeleteValues())
        .where(notDeletedWhere(sysMenu, eq(sysMenu.id, id)))
        .returning({ id: sysMenu.id });
      if (deleted.length === 0) throw new BizError(404, '菜单不存在', 404);
      await invalidateByPattern(app.redis, redisKeys.permAllPattern());
      return ok(true);
    }
  );
};
