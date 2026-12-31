import { index, integer, pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const infraFile = pgTable(
  'infra_file',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    path: varchar('path', { length: 512 }).notNull(),
    url: varchar('url', { length: 1024 }).notNull(),
    mimeType: varchar('mime_type', { length: 128 }).default('application/octet-stream').notNull(),
    size: integer('size').default(0).notNull(),
    storage: varchar('storage', { length: 32 }).default('local').notNull(),
    folder: varchar('folder', { length: 64 }).default('default').notNull(),
    ...tenantColumns,
  },
  (t) => [
    index('idx_infra_file_tenant_folder').on(t.tenantId, t.folder),
    index('idx_infra_file_tenant_path').on(t.tenantId, t.path),
  ]
);
