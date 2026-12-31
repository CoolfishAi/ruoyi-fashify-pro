import { and, asc, eq, ilike, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getCurrentTenantId } from '@/framework/context/request-context';
import { db } from '@/framework/database';
import {
  auditCreateFields,
  auditUpdateFields,
  escapeLike,
  softDeleteValues,
  tenantWhere,
} from '@/framework/database/tenant-repository';
import { ok } from '@/framework/response';
import { BizError } from '@/framework/response/error-handler';
import { booleanOkSchema, idOkSchema, okSchema } from '@/framework/response/schemas';
import { requirePermission } from '@/framework/security/auth';
import { invalidateTenantDeptCache, resolveDataScope } from '@/framework/security/data-scope';
import { buildTree } from '@/framework/utils/tree';
import { sysUser } from '@/modules/system/user/schema';
import { sysDept } from './schema';

const deptNodeBaseSchema = z.object({
  id: z.number(),
  parentId: z.number(),
  name: z.string(),
  sort: z.number(),
  leader: z.string(),
  phone: z.string(),
  email: z.string(),
  status: z.number(),
});

export type DeptTreeNode = z.infer<typeof deptNodeBaseSchema> & {
  children?: DeptTreeNode[];
};

export const deptNodeSchema: z.ZodType<DeptTreeNode> = deptNodeBaseSchema
  .extend({
    children: z.lazy(() => deptNodeSchema.array()).optional(),
  })
  .describe('DeptTreeNode');

async function wouldCreateDeptCycle(tenantId: number, id: number, nextParentId: number): Promise<boolean> {
  if (nextParentId === 0) return false;
  if (id === nextParentId) return true;
  const rows = await db
    .select({ id: sysDept.id, parentId: sysDept.parentId })
    .from(sysDept)
    .where(and(eq(sysDept.tenantId, tenantId), eq(sysDept.deleted, false)));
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

export const deptRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/list',
    {
      preHandler: [requirePermission('system:dept:query')],
      schema: {
        tags: ['部门管理'],
        querystring: z.object({
          name: z.string().optional(),
          status: z.coerce.number().int().optional(),
        }),
        response: { 200: okSchema(z.array(deptNodeSchema)) },
      },
    },
    async (request) => {
      const { name, status } = request.query;
      const scope = await resolveDataScope(request.authUser!, app.redis);
      if (scope.kind === 'filtered' && scope.deptIds.length === 0) {
        return ok([]);
      }
      const rows = await db
        .select()
        .from(sysDept)
        .where(
          tenantWhere(
            sysDept,
            scope.kind === 'filtered' ? inArray(sysDept.id, scope.deptIds) : undefined,
            name ? ilike(sysDept.name, `%${escapeLike(name)}%`) : undefined,
            status !== undefined ? eq(sysDept.status, status) : undefined
          )
        )
        .orderBy(asc(sysDept.sort), asc(sysDept.id));

      return ok(
        buildTree(
          rows.map((d) => ({
            id: d.id,
            parentId: d.parentId,
            name: d.name,
            sort: d.sort,
            leader: d.leader,
            phone: d.phone,
            email: d.email,
            status: d.status,
          }))
        )
      );
    }
  );

  app.get(
    '/simple-list',
    {
      preHandler: [requirePermission('system:dept:query')],
      schema: {
        tags: ['部门管理'],
        response: {
          200: okSchema(z.array(deptNodeSchema)),
        },
      },
    },
    async (request) => {
      const scope = await resolveDataScope(request.authUser!, app.redis);
      if (scope.kind === 'filtered' && scope.deptIds.length === 0) {
        return ok([]);
      }
      const rows = await db
        .select()
        .from(sysDept)
        .where(
          tenantWhere(
            sysDept,
            eq(sysDept.status, 0),
            scope.kind === 'filtered' ? inArray(sysDept.id, scope.deptIds) : undefined
          )
        )
        .orderBy(asc(sysDept.sort), asc(sysDept.id));
      return ok(
        buildTree(
          rows.map((d) => ({
            id: d.id,
            parentId: d.parentId,
            name: d.name,
            sort: d.sort,
            leader: d.leader,
            phone: d.phone,
            email: d.email,
            status: d.status,
          }))
        )
      );
    }
  );

  app.post(
    '/create',
    {
      preHandler: [requirePermission('system:dept:create')],
      schema: {
        tags: ['部门管理'],
        body: z.object({
          parentId: z.number().int().min(0).default(0),
          name: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          leader: z.string().max(64).default(''),
          phone: z.string().max(32).default(''),
          email: z.string().max(128).default(''),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: idOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const scope = await resolveDataScope(request.authUser!, app.redis);
      if (scope.kind === 'filtered') {
        if (request.body.parentId === 0 || !scope.deptIds.includes(request.body.parentId)) {
          throw new BizError(403, '无权限在数据权限范围外创建部门', 403);
        }
      }
      if (request.body.parentId !== 0) {
        const [parent] = await db
          .select({ id: sysDept.id })
          .from(sysDept)
          .where(tenantWhere(sysDept, eq(sysDept.id, request.body.parentId)));
        if (!parent) throw new BizError(400, '上级部门不存在或不属于当前租户');
      }
      const [created] = await db
        .insert(sysDept)
        .values({ ...request.body, tenantId, ...auditCreateFields() })
        .returning({ id: sysDept.id });
      await invalidateTenantDeptCache(app.redis, tenantId);
      return ok({ id: created.id });
    }
  );

  app.put(
    '/update',
    {
      preHandler: [requirePermission('system:dept:update')],
      schema: {
        tags: ['部门管理'],
        body: z.object({
          id: z.number().int().positive(),
          parentId: z.number().int().min(0).default(0),
          name: z.string().min(1).max(64),
          sort: z.number().int().default(0),
          leader: z.string().max(64).default(''),
          phone: z.string().max(32).default(''),
          email: z.string().max(128).default(''),
          status: z.number().int().min(0).max(1).default(0),
        }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { id, ...body } = request.body;
      const scope = await resolveDataScope(request.authUser!, app.redis);
      if (scope.kind === 'filtered') {
        if (!scope.deptIds.includes(id) || body.parentId === 0 || !scope.deptIds.includes(body.parentId)) {
          throw new BizError(403, '无权限修改数据权限范围外的部门', 403);
        }
      }
      if (body.parentId !== 0) {
        const [parent] = await db
          .select({ id: sysDept.id })
          .from(sysDept)
          .where(tenantWhere(sysDept, eq(sysDept.id, body.parentId)));
        if (!parent) throw new BizError(400, '上级部门不存在或不属于当前租户');
      }
      if (await wouldCreateDeptCycle(tenantId, id, body.parentId)) {
        throw new BizError(400, '上级部门不能选择自己或下级部门');
      }
      const updated = await db
        .update(sysDept)
        .set({ ...body, ...auditUpdateFields() })
        .where(tenantWhere(sysDept, eq(sysDept.id, id)))
        .returning({ id: sysDept.id });
      if (updated.length === 0) throw new BizError(404, '部门不存在', 404);
      await invalidateTenantDeptCache(app.redis, tenantId);
      return ok(true);
    }
  );

  app.delete(
    '/delete',
    {
      preHandler: [requirePermission('system:dept:delete')],
      schema: {
        tags: ['部门管理'],
        querystring: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: booleanOkSchema },
      },
    },
    async (request) => {
      const tenantId = getCurrentTenantId();
      const { id } = request.query;
      if (id === 1) throw new BizError(400, '不能删除默认根部门');

      const scope = await resolveDataScope(request.authUser!, app.redis);
      if (scope.kind === 'filtered' && !scope.deptIds.includes(id)) {
        throw new BizError(403, '无权限删除数据权限范围外的部门', 403);
      }

      const child = await db
        .select({ id: sysDept.id })
        .from(sysDept)
        .where(tenantWhere(sysDept, eq(sysDept.parentId, id)))
        .limit(1);
      if (child.length > 0) throw new BizError(400, '存在下级部门，不能删除');

      const userInDept = await db
        .select({ id: sysUser.id })
        .from(sysUser)
        .where(tenantWhere(sysUser, eq(sysUser.deptId, id)))
        .limit(1);
      if (userInDept.length > 0) throw new BizError(400, '部门下仍有用户，不能删除');

      const deleted = await db
        .update(sysDept)
        .set(softDeleteValues())
        .where(tenantWhere(sysDept, eq(sysDept.id, id)))
        .returning({ id: sysDept.id });
      if (deleted.length === 0) throw new BizError(404, '部门不存在', 404);
      await invalidateTenantDeptCache(app.redis, tenantId);
      return ok(true);
    }
  );
};
