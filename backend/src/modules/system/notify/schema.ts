import { boolean, index, integer, pgTable, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysNotifyMessage = pgTable(
  'sys_notify_message',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull(),
    title: varchar('title', { length: 128 }).notNull(),
    content: text('content').notNull(),
    readStatus: boolean('read_status').default(false).notNull(),
    readTime: timestamp('read_time', { withTimezone: true }),
    ...tenantColumns,
  },
  (t) => [index('idx_sys_notify_user').on(t.tenantId, t.userId, t.readStatus)]
);
