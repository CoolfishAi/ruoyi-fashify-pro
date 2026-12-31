import { index, integer, pgTable, serial, text, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const infraOperateLog = pgTable(
  'infra_operate_log',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').default(0).notNull(),
    username: varchar('username', { length: 64 }).default('').notNull(),
    module: varchar('module', { length: 64 }).default('').notNull(),
    method: varchar('method', { length: 16 }).default('').notNull(),
    url: varchar('url', { length: 255 }).default('').notNull(),
    ip: varchar('ip', { length: 64 }).default('').notNull(),
    userAgent: varchar('user_agent', { length: 512 }).default('').notNull(),
    duration: integer('duration').default(0).notNull(),
    resultCode: integer('result_code').default(0).notNull(),
    detail: text('detail').default('').notNull(),
    ...tenantColumns,
  },
  (t) => [
    index('idx_infra_oplog_tenant_time').on(t.tenantId, t.createTime),
    index('idx_infra_oplog_create_time').on(t.createTime),
  ]
);

export const infraLoginLog = pgTable(
  'infra_login_log',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').default(0).notNull(),
    username: varchar('username', { length: 64 }).default('').notNull(),
    result: integer('result').default(0).notNull(),
    message: varchar('message', { length: 255 }).default('').notNull(),
    ip: varchar('ip', { length: 64 }).default('').notNull(),
    userAgent: varchar('user_agent', { length: 512 }).default('').notNull(),
    ...tenantColumns,
  },
  (t) => [
    index('idx_infra_loginlog_tenant_time').on(t.tenantId, t.createTime),
    index('idx_infra_loginlog_create_time').on(t.createTime),
  ]
);
