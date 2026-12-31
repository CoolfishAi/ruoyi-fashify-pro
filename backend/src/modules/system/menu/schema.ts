import { boolean, integer, pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const sysMenu = pgTable('sys_menu', {
  id: serial('id').primaryKey(),
  parentId: integer('parent_id').default(0).notNull(),
  name: varchar('name', { length: 64 }).notNull(),
  permission: varchar('permission', { length: 128 }).default('').notNull(),
  type: integer('type').default(1).notNull(),
  sort: integer('sort').default(0).notNull(),
  path: varchar('path', { length: 255 }).default('').notNull(),
  component: varchar('component', { length: 255 }).default('').notNull(),
  icon: varchar('icon', { length: 64 }).default('').notNull(),
  visible: boolean('visible').default(true).notNull(),
  keepAlive: boolean('keep_alive').default(true).notNull(),
  status: integer('status').default(0).notNull(),
  ...baseColumns,
});
