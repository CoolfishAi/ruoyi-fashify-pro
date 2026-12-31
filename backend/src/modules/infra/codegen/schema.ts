import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, serial, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const infraCodegenTable = pgTable(
  'infra_codegen_table',
  {
    id: serial('id').primaryKey(),
    tableName: varchar('table_name', { length: 128 }).notNull(),
    tableComment: varchar('table_comment', { length: 255 }).default('').notNull(),
    moduleName: varchar('module_name', { length: 64 }).default('biz').notNull(),
    businessName: varchar('business_name', { length: 64 }).notNull(),
    className: varchar('class_name', { length: 64 }).notNull(),
    author: varchar('author', { length: 64 }).default('ruoyi').notNull(),
    templateType: varchar('template_type', { length: 32 }).default('crud').notNull(),
    isTenantScoped: boolean('is_tenant_scoped').default(true).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...baseColumns,
  },
  (t) => [
    uniqueIndex('uq_infra_codegen_table_name').on(t.tableName).where(sql`deleted = false`),
  ]
);

export const infraCodegenColumn = pgTable(
  'infra_codegen_column',
  {
    id: serial('id').primaryKey(),
    tableId: integer('table_id').notNull(),
    columnName: varchar('column_name', { length: 128 }).notNull(),
    columnComment: varchar('column_comment', { length: 255 }).default('').notNull(),
    dataType: varchar('data_type', { length: 64 }).notNull(),
    tsType: varchar('ts_type', { length: 32 }).default('string').notNull(),
    maxLength: integer('max_length'),
    nullable: boolean('nullable').default(false).notNull(),
    primaryKey: boolean('primary_key').default(false).notNull(),
    ordinalPosition: integer('ordinal_position').default(0).notNull(),
    htmlType: varchar('html_type', { length: 32 }).default('input').notNull(),
    dictType: varchar('dict_type', { length: 128 }).default('').notNull(),
    listOperation: boolean('list_operation').default(false).notNull(),
    listOperationCondition: varchar('list_operation_condition', { length: 16 }).default('=').notNull(),
    listOperationResult: boolean('list_operation_result').default(true).notNull(),
    createOperation: boolean('create_operation').default(true).notNull(),
    updateOperation: boolean('update_operation').default(true).notNull(),
    ...baseColumns,
  },
  (t) => [index('idx_infra_codegen_col_table').on(t.tableId, t.ordinalPosition)]
);
