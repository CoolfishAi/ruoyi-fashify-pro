import { integer, pgTable, serial, text, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysNotice = pgTable('sys_notice', {
  id: serial('id').primaryKey(),
  title: varchar('title', { length: 128 }).notNull(),
  type: integer('type').default(1).notNull(),
  content: text('content').default('').notNull(),
  status: integer('status').default(0).notNull(),
  ...tenantColumns,
});
