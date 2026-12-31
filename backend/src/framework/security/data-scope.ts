import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type Redis from 'ioredis';
import { db } from '@/framework/database';
import { BizError } from '@/framework/response/error-handler';
import { sysDept } from '@/modules/system/dept/schema';
import { DATA_SCOPE, redisKeys } from './constants';
import type { AuthUserContext } from './session';

const DEPT_CACHE_TTL_SECONDS = 300;

export interface TenantDeptSummary {
  id: number;
  parentId: number;
  name: string;
  status: number;
}

export type ResolvedDataScope =
  | { kind: 'all' }
  | { kind: 'filtered'; deptIds: number[]; includeSelfUserId: number | null };

export async function loadTenantDepts(tenantId: number, redis?: Redis): Promise<TenantDeptSummary[]> {
  const cacheKey = redisKeys.deptTree(tenantId);
  if (redis) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as TenantDeptSummary[];
      } catch {
        await redis.del(cacheKey);
      }
    }
  }

  const depts = await db
    .select({
      id: sysDept.id,
      parentId: sysDept.parentId,
      name: sysDept.name,
      status: sysDept.status,
    })
    .from(sysDept)
    .where(and(eq(sysDept.tenantId, tenantId), eq(sysDept.deleted, false)))
    .orderBy(asc(sysDept.sort), asc(sysDept.id));

  if (redis) {
    await redis.set(cacheKey, JSON.stringify(depts), 'EX', DEPT_CACHE_TTL_SECONDS);
  }
  return depts;
}

export async function invalidateTenantDeptCache(redis: Redis, tenantId: number) {
  await redis.del(redisKeys.deptTree(tenantId));
}

export function collectDeptSubtreeIds(
  depts: ReadonlyArray<{ id: number; parentId: number }>,
  rootDeptId: number
): number[] {
  if (rootDeptId <= 0) return [];
  const childrenMap = new Map<number, number[]>();
  for (const d of depts) {
    const list = childrenMap.get(d.parentId) ?? [];
    list.push(d.id);
    childrenMap.set(d.parentId, list);
  }

  const visited = new Set<number>([rootDeptId]);
  const queue = [rootDeptId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const childId of childrenMap.get(current) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }
  return [...visited];
}

export async function resolveDataScope(
  authUser: AuthUserContext,
  redis?: Redis
): Promise<ResolvedDataScope> {
  if (authUser.isPlatformAdmin || authUser.roleScopes.length === 0) {
    return authUser.isPlatformAdmin
      ? { kind: 'all' }
      : { kind: 'filtered', deptIds: [], includeSelfUserId: authUser.userId };
  }

  const deptSet = new Set<number>();
  let includeSelfUserId: number | null = null;
  let cachedSubtree: number[] | null = null;

  for (const role of authUser.roleScopes) {
    if (role.dataScope === DATA_SCOPE.ALL) {
      return { kind: 'all' };
    }
    if (role.dataScope === DATA_SCOPE.CUSTOM) {
      for (const id of role.dataScopeDeptIds) deptSet.add(id);
    } else if (role.dataScope === DATA_SCOPE.DEPT) {
      if (authUser.deptId > 0) deptSet.add(authUser.deptId);
    } else if (role.dataScope === DATA_SCOPE.DEPT_AND_CHILD) {
      if (!cachedSubtree) {
        const depts = await loadTenantDepts(authUser.tenantId, redis);
        cachedSubtree = collectDeptSubtreeIds(depts, authUser.deptId);
      }
      for (const id of cachedSubtree) deptSet.add(id);
    } else if (role.dataScope === DATA_SCOPE.SELF) {
      includeSelfUserId = authUser.userId;
    }
  }

  return {
    kind: 'filtered',
    deptIds: [...deptSet],
    includeSelfUserId,
  };
}

export async function assertDataScopeWithinCaller(
  authUser: AuthUserContext,
  targetScope: number,
  targetDeptIds: number[] = []
): Promise<void> {
  if (authUser.isPlatformAdmin) return;
  const callerScope = await resolveDataScope(authUser);
  if (callerScope.kind === 'all') return;

  if (targetScope === DATA_SCOPE.ALL) {
    throw new BizError(403, '不能分配超出自身数据权限范围的角色或数据权限', 403);
  }
  if (targetScope === DATA_SCOPE.SELF) return;

  const allowedSet = new Set(callerScope.deptIds);
  if (targetScope === DATA_SCOPE.CUSTOM) {
    if (targetDeptIds.some((id) => !allowedSet.has(id))) {
      throw new BizError(403, '不能分配超出自身数据权限范围的部门', 403);
    }
    return;
  }
  if (targetScope === DATA_SCOPE.DEPT) {
    if (authUser.deptId <= 0 || !allowedSet.has(authUser.deptId)) {
      throw new BizError(403, '不能分配超出自身数据权限范围的数据权限', 403);
    }
    return;
  }
  if (targetScope === DATA_SCOPE.DEPT_AND_CHILD) {
    if (authUser.deptId <= 0) {
      throw new BizError(403, '不能分配超出自身数据权限范围的数据权限', 403);
    }
    const depts = await loadTenantDepts(authUser.tenantId);
    const subtree = collectDeptSubtreeIds(depts, authUser.deptId);
    if (subtree.some((id) => !allowedSet.has(id))) {
      throw new BizError(403, '不能分配超出自身数据权限范围的数据权限', 403);
    }
  }
}

export function buildDataScopeSql(
  scope: ResolvedDataScope,
  deptColumn: AnyPgColumn,
  userColumn: AnyPgColumn
): SQL | undefined {
  if (scope.kind === 'all') return undefined;

  const branches: SQL[] = [];
  if (scope.deptIds.length > 0) {
    branches.push(inArray(deptColumn, scope.deptIds));
  }
  if (scope.includeSelfUserId !== null) {
    branches.push(eq(userColumn, scope.includeSelfUserId));
  }
  if (branches.length === 0) {
    return sql`1 = 0`;
  }
  return branches.length === 1 ? branches[0] : or(...branches);
}
