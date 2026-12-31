import { integer, jsonb, pgTable, serial, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysRole = pgTable(
  'sys_role',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 64 }).notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    sort: integer('sort').default(0).notNull(),
    status: integer('status').default(0).notNull(),
    dataScope: integer('data_scope').default(1).notNull(),
    dataScopeDeptIds: jsonb('data_scope_dept_ids').$type<number[]>().default([]).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...tenantColumns,
  },
  (t) => [uniqueIndex('uq_sys_role_tenant_code').on(t.tenantId, t.code)]
);

export const sysRoleMenu = pgTable(
  'sys_role_menu',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id').notNull(),
    menuId: integer('menu_id').notNull(),
    tenantId: integer('tenant_id').default(1).notNull(),
  },
  (t) => [uniqueIndex('uq_sys_role_menu').on(t.tenantId, t.roleId, t.menuId)]
);
