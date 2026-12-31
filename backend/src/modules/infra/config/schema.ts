import { boolean, pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const infraConfig = pgTable('infra_config', {
  id: serial('id').primaryKey(),
  category: varchar('category', { length: 64 }).default('system').notNull(),
  name: varchar('name', { length: 64 }).notNull(),
  key: varchar('key', { length: 128 }).notNull().unique(),
  value: varchar('value', { length: 512 }).notNull(),
  visible: boolean('visible').default(true).notNull(),
  remark: varchar('remark', { length: 500 }).default('').notNull(),
  ...baseColumns,
});
