---
name: review-pr
description: Audit a diff or pull request in ruoyi-fastify-pro for multi-tenant isolation, RBAC, cache invalidation, audit redaction, schema migration, and frontend contract regressions.
---

# Review PR

Inspect the actual diff (`git diff` or PR diff) and report only concrete findings backed by file paths, line numbers, and failure scenarios.

## 1. Multi-tenant and platform security

- Every query and update on the 12 `tenantColumns` tables (`docs/architecture.md`) filters via `tenantWhere()`. Check joins and subqueries (`sys_dept`, `sys_role`, `sys_post`, `sys_user`) so foreign IDs from another tenant cannot be bound.
- Platform-global table mutations (`sys_tenant`, `sys_tenant_package`, `sys_menu`, `infra_config`, `infra_job`) include `requirePlatformAdmin()` in `preHandler`.
- No route trusts raw `request.headers['tenant-id']` after `authenticate` when `request.authUser.tenantId` or `getCurrentTenantId()` is available.
- Ordinary tenants cannot assign `super_admin` role codes or menus outside their `sys_tenant_package.menuIds`.
- Dept-scoped listings apply `resolveDataScope` and `buildDataScopeSql` from `backend/src/framework/security/data-scope.ts`.

## 2. Cache invalidation and session safety

- User status, dept, role, or profile mutations call `invalidateUserPermCache(app.redis, tenantId, userId)`.
- Role or tenant mutations call `invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId))`.
- Menu or tenant package mutations call `invalidateByPattern(app.redis, redisKeys.permAllPattern())`.
- Dict type or dict data mutations clear `redisKeys.dictCache(dictType)`.
- Logout and force-logout call `revokeAccessSession` so the access `jti` enters `ruoyi:blacklist:*`.
- SSE endpoints use 30-second one-time Redis tickets (`POST /sse-ticket` and `GET /sse?ticket=`), never `?token=<jwt>`.

## 3. Data integrity, audit logs, and responses

- Soft-deletable entity tables use `softDeleteValues()` rather than `db.delete(...)` (only join tables `sys_user_role`, `sys_user_post`, `sys_role_menu` and log retention cleanup physically delete).
- Schema changes include generated SQL plus `backend/drizzle/meta/_journal.json` (no `db:push`-only changes).
- Explicit-ID inserts in `backend/src/framework/database/seed.ts` appear in `seededTables` and use `.onConflictDoNothing()`.
- Routes declare `FastifyPluginAsyncZod` with `okSchema` or `pageSchema` responses and format `Date` values with `toIso()`.
- New password, token, or secret fields are listed in `SENSITIVE_KEYS` inside `backend/src/framework/audit/operate-log-hook.ts`.

## 4. Frontend contract

- Views and stores call `http.<method><T>` (1 type argument) from `frontend/src/utils/request.ts` rather than raw `axios` or legacy 2-generic calls.
- Action buttons use `v-hasPermi` or `v-hasRole`, and pages rely on dynamic routes from `sys_menu` rather than hardcoded sidebar arrays.
- API calls never use path traversal like `/admin-api/../health`.

## 5. Verification proof

- Confirm `pnpm check:repo`, `pnpm typecheck`, `pnpm lint`, `pnpm test:backend`, and `pnpm build` passed on the current head, plus `pnpm test:e2e` for UI or auth changes.
