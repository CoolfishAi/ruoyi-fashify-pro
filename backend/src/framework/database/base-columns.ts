import { boolean, integer, timestamp, varchar } from 'drizzle-orm/pg-core';

export const baseColumns = {
  creator: varchar('creator', { length: 64 }).default('').notNull(),
  createTime: timestamp('create_time', { withTimezone: true }).defaultNow().notNull(),
  updater: varchar('updater', { length: 64 }).default('').notNull(),
  updateTime: timestamp('update_time', { withTimezone: true }).defaultNow().notNull(),
  deleted: boolean('deleted').default(false).notNull(),
};

export const tenantColumns = {
  ...baseColumns,
  tenantId: integer('tenant_id').default(1).notNull(),
};
