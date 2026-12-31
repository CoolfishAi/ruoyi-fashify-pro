import { integer, jsonb, pgTable, serial, timestamp, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const sysTenantPackage = pgTable('sys_tenant_package', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 64 }).notNull(),
  status: integer('status').default(0).notNull(),
  menuIds: jsonb('menu_ids').$type<number[]>().default([]).notNull(),
  remark: varchar('remark', { length: 500 }).default('').notNull(),
  ...baseColumns,
});

export const sysTenant = pgTable('sys_tenant', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 64 }).notNull(),
  packageId: integer('package_id').default(1).notNull(),
  contactName: varchar('contact_name', { length: 64 }).default('').notNull(),
  contactMobile: varchar('contact_mobile', { length: 32 }).default('').notNull(),
  domain: varchar('domain', { length: 128 }).default('').notNull(),
  status: integer('status').default(0).notNull(),
  accountCount: integer('account_count').default(100).notNull(),
  expireTime: timestamp('expire_time', { withTimezone: true }).notNull(),
  remark: varchar('remark', { length: 500 }).default('').notNull(),
  ...baseColumns,
});
