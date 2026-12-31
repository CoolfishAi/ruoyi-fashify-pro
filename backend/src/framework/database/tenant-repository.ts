import { and, eq, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { getCurrentTenantId, getCurrentUsername } from '@/framework/context/request-context';

export interface SoftDeletableTable {
  deleted: AnyPgColumn;
}

export interface TenantScopedTable extends SoftDeletableTable {
  tenantId: AnyPgColumn;
}

export function notDeletedWhere(table: SoftDeletableTable, ...conditions: Array<SQL | undefined>): SQL {
  const active = [eq(table.deleted, false), ...conditions.filter((c): c is SQL => Boolean(c))];
  return active.length === 1 ? active[0] : and(...active)!;
}

export function tenantWhere(
  table: TenantScopedTable,
  ...conditions: Array<SQL | undefined>
): SQL {
  const tenantId = getCurrentTenantId();
  return notDeletedWhere(table, eq(table.tenantId, tenantId), ...conditions);
}

export function auditCreateFields() {
  const username = getCurrentUsername();
  const now = new Date();
  return {
    creator: username,
    updater: username,
    createTime: now,
    updateTime: now,
    deleted: false,
  };
}

export function auditUpdateFields() {
  return {
    updater: getCurrentUsername(),
    updateTime: new Date(),
  };
}

export function softDeleteValues() {
  return {
    deleted: true,
    updater: getCurrentUsername(),
    updateTime: new Date(),
  };
}

export function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}
