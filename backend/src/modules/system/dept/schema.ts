import { index, integer, pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysDept = pgTable(
  'sys_dept',
  {
    id: serial('id').primaryKey(),
    parentId: integer('parent_id').default(0).notNull(),
    name: varchar('name', { length: 64 }).notNull(),
    sort: integer('sort').default(0).notNull(),
    leader: varchar('leader', { length: 64 }).default('').notNull(),
    phone: varchar('phone', { length: 32 }).default('').notNull(),
    email: varchar('email', { length: 128 }).default('').notNull(),
    status: integer('status').default(0).notNull(),
    ...tenantColumns,
  },
  (t) => [index('idx_sys_dept_tenant_parent').on(t.tenantId, t.parentId)]
);
