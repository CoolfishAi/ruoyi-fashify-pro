---
name: review-pr
description: Audit a diff or pull request in ruoyi-fastify-pro for multi-tenant isolation, RBAC, cache invalidation, audit redaction, schema migration, and frontend contract regressions.
---

# Review PR

Inspect the actual diff (`git diff` or PR diff) and report only concrete findings backed by file paths, line numbers, and failure scenarios.

## 1. Multi-tenant and platform security

- Queries and updates on `tenantColumns` tables (`docs/architecture.md`) filter via `tenantWhere()`. Join tables without `deleted` (`sys_user_role`, `sys_user_post`, `sys_role_menu`) filter explicitly by `eq(table.tenantId, tenantId)`. Verify foreign IDs (`deptId`, `roleIds`, `postIds`) belong to the same tenant.
- Platform mutations and platform-only endpoints (`sys_tenant`, `sys_tenant_package`, `sys_menu`, `sys_dict_type`/`sys_dict_data` writes and cache refresh, `infra_config`, `infra_job`, `/infra/codegen/*`, `/infra/monitor/{server,redis}`) include `requirePlatformAdmin()` in `preHandler`.
- No route trusts raw `request.headers['tenant-id']` after `authenticate` when `request.authUser.tenantId` or `getCurrentTenantId()` is available.
- Ordinary tenants cannot assign `super_admin` role codes, escalate into broader roles/depts outside their data scope, or exceed `sys_tenant_package.menuIds` (fail-closed `[]` when package is missing/disabled/empty).
- Dept-scoped mutations and listings enforce `resolveDataScope` and `buildDataScopeSql` from `backend/src/framework/security/data-scope.ts`.

## 2. Cache invalidation, tokens, and session safety

- Verify every auth/user/role/menu/tenant/package/dict mutation invalidates the matching `ruoyi:*` keys listed in `docs/architecture.md` §5, imported from `redisKeys` in `backend/src/framework/security/constants.ts`.
- Single-use tokens (refresh token, captcha, SSE ticket) consume atomically via `redis.getdel`.
- Logout and force-logout revoke both access `jti` (`ruoyi:blacklist:*`) and paired `refreshJti`.
- SSE endpoints use 30-second one-time Redis tickets (`POST /sse-ticket` and `GET /sse?ticket=`), never `?token=<jwt>`.

## 3. Data integrity, audit logs, files, and responses

- Soft-deletable entity tables use `softDeleteValues()` rather than `db.delete(...)`.
- Schema changes include generated SQL plus `backend/drizzle/meta/_journal.json` (no `db:push`-only changes).
- Explicit-ID inserts in `backend/src/framework/database/seed.ts` appear in `seededTables` and stay idempotent; `SEED_MENUS` leaf components exist under `frontend/src/views/`.
- Routes declare `FastifyPluginAsyncZod` with `okSchema` or `pageSchema` responses and format `Date` values with `toIso()`.
- New password, token, or secret fields are covered in `SENSITIVE_KEYS` inside `backend/src/framework/audit/operate-log-hook.ts`.
- File endpoints enforce `infra:file:create` on upload (self-avatar uses `/system/user/profile/avatar`), tenant-scoped HMAC signatures (`signFileContentUrl` only after verifying tenant ownership), `deleted = false` on download, `Cache-Control: private`, safe RFC 5987 `Content-Disposition` encoding for non-ASCII filenames, and `nosniff` + `CSP sandbox` headers.
- Hidden configs (`visible = false`) stay masked in responses and operate logs, never overwrite secrets with blank strings, and require an explicit value when switching `visible` to `true`.
- Platform admin mutations never allow disabling, deleting, or removing `super_admin` from the last active platform admin.

## 4. Frontend contract

- Views, stores, hooks, and components call Orval generated functions from `frontend/src/api/index.ts` via `unwrapApi(...)`, never raw `axios` or hand-written `http`/`apiRequest` calls (except `uploadMultipart` and `downloadBlob`).
- Action controls match backend permissions with `v-hasPermi` or `v-hasRole`, including shared dialogs like `FileSpaceDialog.vue`.
- Unrecoverable `401` and logout/guard failure paths reset `auth`, `permission`, `tagsView`, and `notify` stores plus `resetDynamicRoutes()`.
- No `/admin-api/..` path traversal or `/sse?token=` query strings.

## 5. Verification proof

- Confirm `pnpm verify` (`check:repo`, `typecheck`, `lint`, `test:backend`, `build`) passed on the current head, plus `pnpm test:e2e` for UI, auth, or routing changes.
