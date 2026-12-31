import { index, integer, pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const sysDictType = pgTable('sys_dict_type', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 64 }).notNull(),
  type: varchar('type', { length: 64 }).notNull().unique(),
  status: integer('status').default(0).notNull(),
  remark: varchar('remark', { length: 500 }).default('').notNull(),
  ...baseColumns,
});

export const sysDictData = pgTable(
  'sys_dict_data',
  {
    id: serial('id').primaryKey(),
    dictType: varchar('dict_type', { length: 64 }).notNull(),
    label: varchar('label', { length: 64 }).notNull(),
    value: varchar('value', { length: 64 }).notNull(),
    colorType: varchar('color_type', { length: 32 }).default('').notNull(),
    cssClass: varchar('css_class', { length: 64 }).default('').notNull(),
    sort: integer('sort').default(0).notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...baseColumns,
  },
  (t) => [index('idx_sys_dict_data_type').on(t.dictType)]
);
