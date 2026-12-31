import { integer, pgTable, serial, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysPost = pgTable(
  'sys_post',
  {
    id: serial('id').primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 64 }).notNull(),
    sort: integer('sort').default(0).notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...tenantColumns,
  },
  (t) => [uniqueIndex('uq_sys_post_tenant_code').on(t.tenantId, t.code)]
);

export const sysUserPost = pgTable(
  'sys_user_post',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull(),
    postId: integer('post_id').notNull(),
    tenantId: integer('tenant_id').default(1).notNull(),
  },
  (t) => [uniqueIndex('uq_sys_user_post').on(t.tenantId, t.userId, t.postId)]
);
