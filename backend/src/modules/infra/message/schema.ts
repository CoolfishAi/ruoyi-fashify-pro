import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { baseColumns, tenantColumns } from '@/framework/database/base-columns';

export const infraMsgChannel = pgTable(
  'infra_msg_channel',
  {
    id: serial('id').primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 64 }).notNull(),
    channelType: varchar('channel_type', { length: 32 }).notNull(),
    provider: varchar('provider', { length: 32 }).notNull(),
    configJson: text('config_json').default('').notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...baseColumns,
  },
  (t) => [
    uniqueIndex('uq_infra_msg_channel_code').on(t.code).where(sql`deleted = false`),
  ]
);

export const infraMsgTemplate = pgTable(
  'infra_msg_template',
  {
    id: serial('id').primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 64 }).notNull(),
    channelCode: varchar('channel_code', { length: 64 }).notNull(),
    subject: varchar('subject', { length: 255 }).default('').notNull(),
    content: text('content').notNull(),
    params: jsonb('params').$type<string[]>().default([]).notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...baseColumns,
  },
  (t) => [
    uniqueIndex('uq_infra_msg_template_code').on(t.code).where(sql`deleted = false`),
  ]
);

export const infraMsgLog = pgTable(
  'infra_msg_log',
  {
    id: serial('id').primaryKey(),
    channelCode: varchar('channel_code', { length: 64 }).notNull(),
    channelType: varchar('channel_type', { length: 32 }).notNull(),
    templateCode: varchar('template_code', { length: 64 }).default('').notNull(),
    recipient: varchar('recipient', { length: 255 }).notNull(),
    subject: varchar('subject', { length: 255 }).default('').notNull(),
    content: text('content').default('').notNull(),
    params: jsonb('params').$type<Record<string, string>>().default({}).notNull(),
    status: integer('status').default(0).notNull(),
    errorMsg: varchar('error_msg', { length: 1000 }).default('').notNull(),
    sendTime: timestamp('send_time', { withTimezone: true }).defaultNow().notNull(),
    ...tenantColumns,
  },
  (t) => [
    index('idx_infra_msg_log_tenant_time').on(t.tenantId, t.createTime),
    index('idx_infra_msg_log_create_time').on(t.createTime),
  ]
);
