import { boolean, index, integer, pgTable, serial, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { tenantColumns } from '@/framework/database/base-columns';

export const sysUser = pgTable(
  'sys_user',
  {
    id: serial('id').primaryKey(),
    username: varchar('username', { length: 64 }).notNull(),
    password: varchar('password', { length: 255 }).notNull(),
    nickname: varchar('nickname', { length: 64 }).notNull(),
    deptId: integer('dept_id').default(1).notNull(),
    mobile: varchar('mobile', { length: 32 }).default('').notNull(),
    email: varchar('email', { length: 128 }).default('').notNull(),
    avatar: varchar('avatar', { length: 512 }).default('').notNull(),
    totpEnabled: boolean('totp_enabled').default(false).notNull(),
    totpSecret: varchar('totp_secret', { length: 255 }).default('').notNull(),
    status: integer('status').default(0).notNull(),
    remark: varchar('remark', { length: 500 }).default('').notNull(),
    ...tenantColumns,
  },
  (t) => [
    uniqueIndex('uq_sys_user_tenant_username').on(t.tenantId, t.username),
    index('idx_sys_user_tenant_dept').on(t.tenantId, t.deptId),
  ]
);

export const sysUserRole = pgTable(
  'sys_user_role',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull(),
    roleId: integer('role_id').notNull(),
    tenantId: integer('tenant_id').default(1).notNull(),
  },
  (t) => [uniqueIndex('uq_sys_user_role').on(t.tenantId, t.userId, t.roleId)]
);
