import { index, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { baseColumns } from '@/framework/database/base-columns';

export const infraJob = pgTable(
  'infra_job',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 64 }).notNull(),
    handlerName: varchar('handler_name', { length: 64 }).notNull(),
    handlerParam: varchar('handler_param', { length: 512 }).default('').notNull(),
    cronExpression: varchar('cron_expression', { length: 64 }).notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...baseColumns,
  },
  (t) => [uniqueIndex('uq_infra_job_name').on(t.name)]
);

export const infraJobLog = pgTable(
  'infra_job_log',
  {
    id: serial('id').primaryKey(),
    jobId: integer('job_id').notNull(),
    handlerName: varchar('handler_name', { length: 64 }).notNull(),
    handlerParam: varchar('handler_param', { length: 512 }).default('').notNull(),
    status: integer('status').default(0).notNull(),
    duration: integer('duration').default(0).notNull(),
    result: text('result').default('').notNull(),
    beginTime: timestamp('begin_time', { withTimezone: true }).defaultNow().notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).defaultNow().notNull(),
    ...baseColumns,
  },
  (t) => [
    index('idx_infra_job_log_job').on(t.jobId, t.createTime),
    index('idx_infra_job_log_create_time').on(t.createTime),
  ]
);
