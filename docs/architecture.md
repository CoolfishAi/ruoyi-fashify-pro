# RuoYi-Fastify-Pro Architecture Reference

Living reference for cross-cutting runtime contracts. Verify registries and invariants with `pnpm check:repo`.

## 1. Repository and module registry

The repository holds three standalone pnpm packages (`backend/`, `frontend/`, and `frontend-react/`). Backend modules follow a flat `backend/src/modules/<domain>/<module>/{schema,routes}.ts` layout and register in `APP_MODULES` inside `backend/src/framework/module-loader.ts`.

| Domain | Module | Route prefix | Schema file |
| --- | --- | --- | --- |
| system | `system.auth` | `/admin-api/system/auth` | None (uses user, role, menu, tenant, log) |
| system | `system.user` | `/admin-api/system/user` | `backend/src/modules/system/user/schema.ts` |
| system | `system.role` | `/admin-api/system/role` | `backend/src/modules/system/role/schema.ts` |
| system | `system.menu` | `/admin-api/system/menu` | `backend/src/modules/system/menu/schema.ts` |
| system | `system.dept` | `/admin-api/system/dept` | `backend/src/modules/system/dept/schema.ts` |
| system | `system.post` | `/admin-api/system/post` | `backend/src/modules/system/post/schema.ts` |
| system | `system.dict` | `/admin-api/system/dict` | `backend/src/modules/system/dict/schema.ts` |
| system | `system.tenant` | `/admin-api/system/tenant` | `backend/src/modules/system/tenant/schema.ts` |
| system | `system.notice` | `/admin-api/system/notice` | `backend/src/modules/system/notice/schema.ts` |
| system | `system.notify` | `/admin-api/system/notify` | `backend/src/modules/system/notify/schema.ts` |
| system | `system.online` | `/admin-api/system/online` | None (reads Redis `ruoyi:session:*`) |
| infra | `infra.config` | `/admin-api/infra/config` | `backend/src/modules/infra/config/schema.ts` |
| infra | `infra.log` | `/admin-api/infra/log` | `backend/src/modules/infra/log/schema.ts` |
| infra | `infra.file` | `/admin-api/infra/file` | `backend/src/modules/infra/file/schema.ts` |
| infra | `infra.job` | `/admin-api/infra/job` | `backend/src/modules/infra/job/schema.ts` |
| infra | `infra.monitor` | `/admin-api/infra/monitor` | None |
| infra | `infra.codegen` | `/admin-api/infra/codegen` | `backend/src/modules/infra/codegen/schema.ts` |
| infra | `infra.message` | `/admin-api/infra/message` | `backend/src/modules/infra/message/schema.ts` |

## 2. Backend request lifecycle

Defined in `backend/src/app.ts`, `backend/src/framework/security/auth.ts`, `backend/src/framework/audit/operate-log-hook.ts`, and `backend/src/framework/response/error-handler.ts`.

1. Fastify initializes `trustProxy` via `resolveTrustProxy(process.env.TRUST_PROXY)` (default `1`, trusting 1 reverse-proxy hop; `'false'`/`'0'` disables it) and registers plugins in order: `helmet`, `cors` (default origins include `5173` and Playwright `5179`), `multipart` (20 MB, 5 files), Redis-backed `rateLimit`, `@fastify/jwt` default access secret, `@fastify/jwt` `refresh` namespace, `fastify-metrics` (`/metrics`, optional `METRICS_TOKEN` Bearer guard), and Swagger (`/docs`, enabled when `ENABLE_DOCS=true` or non-production).
2. `onRequest` initializes `requestContext` (`AsyncLocalStorage`) with `requestId`, `locale` parsed from `Accept-Language` (`'zh-CN' | 'en-US'`), and `tenantId` parsed from header `tenant-id` (or resolved via cached `Host` lookup against `sys_tenant.domain`, fallback `1`), and records `requestStartTime` for audit timing.
3. Route `preHandler` runs `authenticate`, `requirePermission(code)`, or `requirePlatformAdmin()`:
   - Verifies JWT access token and checks `tokenType === 'access'` and non-empty `jti`.
   - Rejects blacklisted `jti` via Redis `ruoyi:blacklist:<jti>`.
   - Loads `AuthUserContext` from Redis cache (`ruoyi:perm:<tenantId>:<userId>`, TTL 300s) or PostgreSQL (verifies active non-expired tenant, active user, tenant package menu ceiling with fail-closed `[]` for missing/disabled/empty non-platform packages, active roles, and active menus).
   - Overwrites `requestContext` store with verified `tenantId`, `userId`, `username`, `deptId`, and `isPlatformAdmin`, neutralizing forged `tenant-id` headers on authenticated routes.
4. `fastify-type-provider-zod` validates `params`, `querystring`, and `body`, runs the handler, and serializes responses against declared `okSchema` or `pageSchema`.
5. `onResponse` in `registerOperateLogHook` persists mutating `/admin-api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`, excluding login and refresh) into `infra_operate_log`, defaults unauthenticated `tenantId` to `1`, redacts keys listed in `SENSITIVE_KEYS` inside `backend/src/framework/audit/operate-log-hook.ts` case-insensitively in both payload and URL query string, and wraps overlong JSON payloads in `{ truncated: true, preview }`. Persistence failures log a warning without breaking the response.
6. Thrown errors go to `globalErrorHandler`.

## 3. Database table matrix

All module schema files are re-exported in `backend/src/framework/database/schema.ts`. Base column sets live in `backend/src/framework/database/base-columns.ts`.

### Soft-deletable tenant-scoped tables (`tenantColumns`, query via `tenantWhere()`)

| Table | Schema file | Delete mode | Unique constraints |
| --- | --- | --- | --- |
| `sys_dept` | `modules/system/dept/schema.ts` | Soft (`softDeleteValues`) | None |
| `sys_post` | `modules/system/post/schema.ts` | Soft | `uq_sys_post_tenant_code (tenant_id, code)` |
| `sys_role` | `modules/system/role/schema.ts` | Soft | `uq_sys_role_tenant_code (tenant_id, code)` |
| `sys_user` | `modules/system/user/schema.ts` | Soft | `uq_sys_user_tenant_username (tenant_id, username)` |
| `sys_notice` | `modules/system/notice/schema.ts` | Soft | None |
| `sys_notify_message` | `modules/system/notify/schema.ts` | Soft | None |
| `infra_file` | `modules/infra/file/schema.ts` | Soft | None |
| `infra_operate_log` | `modules/infra/log/schema.ts` | Batched retention cleanup (`job/scheduler.ts`) | None |
| `infra_login_log` | `modules/infra/log/schema.ts` | Batched retention cleanup (`job/scheduler.ts`) | None |
| `infra_msg_log` | `modules/infra/message/schema.ts` | Batched retention cleanup (`job/scheduler.ts`) | None |

### Tenant-scoped join tables (explicit `tenantId`, no `deleted` column)

Query and delete using explicit `eq(table.tenantId, tenantId)` inside replacement transactions. Do not pass these tables to `tenantWhere()`.

| Table | Schema file | Delete mode | Unique constraints |
| --- | --- | --- | --- |
| `sys_user_post` | `modules/system/post/schema.ts` | Physical (join table) | `uq_sys_user_post (tenant_id, user_id, post_id)` |
| `sys_role_menu` | `modules/system/role/schema.ts` | Physical (join table) | `uq_sys_role_menu (tenant_id, role_id, menu_id)` |
| `sys_user_role` | `modules/system/user/schema.ts` | Physical (join table) | `uq_sys_user_role (tenant_id, user_id, role_id)` |

### Platform and global tables (`baseColumns`, query via `notDeletedWhere()`)

| Table | Schema file | Mutation guard | Unique constraints |
| --- | --- | --- | --- |
| `sys_tenant_package` | `modules/system/tenant/schema.ts` | `requirePlatformAdmin()` | None |
| `sys_tenant` | `modules/system/tenant/schema.ts` | `requirePlatformAdmin()` | None |
| `sys_menu` | `modules/system/menu/schema.ts` | `requirePlatformAdmin()` | None |
| `sys_dict_type` | `modules/system/dict/schema.ts` | `requirePlatformAdmin()` + `system:dict:*` | `unique(type)` |
| `sys_dict_data` | `modules/system/dict/schema.ts` | `requirePlatformAdmin()` + `system:dict:*` | None |
| `infra_config` | `modules/infra/config/schema.ts` | `requirePlatformAdmin()` | `unique(key)` |
| `infra_job` | `modules/infra/job/schema.ts` | `requirePlatformAdmin()` (reads and writes) | `uq_infra_job_name (name)` |
| `infra_job_log` | `modules/infra/job/schema.ts` | Written by `jobScheduler`, batched retention cleanup, reads guarded by `requirePlatformAdmin()` | None |
| `infra_codegen_table` | `modules/infra/codegen/schema.ts` | `requirePlatformAdmin()` (soft delete) | `uq_infra_codegen_table_name (table_name) WHERE deleted = false` |
| `infra_codegen_column` | `modules/infra/codegen/schema.ts` | `requirePlatformAdmin()` (soft delete) | None |
| `infra_msg_channel` | `modules/infra/message/schema.ts` | `requirePlatformAdmin()` (soft delete) | `uq_infra_msg_channel_code (code) WHERE deleted = false` |
| `infra_msg_template` | `modules/infra/message/schema.ts` | `requirePlatformAdmin()` (soft delete) | `uq_infra_msg_template_code (code) WHERE deleted = false` |

Non-table platform-only endpoints also guard with `requirePlatformAdmin()`: `/admin-api/infra/codegen/*`, `/admin-api/infra/monitor/{server,redis}`, and `POST /admin-api/system/dict/refresh-cache`.

All unique indexes above except the three partial indexes (`uq_infra_codegen_table_name`, `uq_infra_msg_channel_code`, `uq_infra_msg_template_code`, which filter `WHERE deleted = false` so soft-deleted configs can be recreated) are full indexes without `WHERE deleted = false`. Soft-deleted rows still reserve unique values on those full indexes.

## 4. Five-level data scope flow

Implemented in `backend/src/framework/security/data-scope.ts` using `DATA_SCOPE` constants in `backend/src/framework/security/constants.ts`.

| Code | Constant | Scope rule |
| --- | --- | --- |
| `1` | `DATA_SCOPE.ALL` | All rows within current tenant (short-circuits union) |
| `2` | `DATA_SCOPE.CUSTOM` | Rows whose `deptId` is in `role.dataScopeDeptIds` |
| `3` | `DATA_SCOPE.DEPT` | Rows whose `deptId` equals `authUser.deptId` |
| `4` | `DATA_SCOPE.DEPT_AND_CHILD` | Rows in `authUser.deptId` and all active descendant depts in the same tenant |
| `5` | `DATA_SCOPE.SELF` | Rows owned by `authUser.userId` |

Evaluation rules:

- Platform admins (`tenantId === 1 && roles.includes('super_admin')`) always resolve to `{ kind: 'all' }`.
- Users with zero active roles fall back to `SELF` only.
- Users with multiple roles receive the union of all allowed department IDs and optional `includeSelfUserId`.
- `buildDataScopeSql(scope, deptColumn, userColumn)` returns `undefined` for `all`, an `OR` clause for filtered scopes, or `1 = 0` when no branch matches.

## 5. Redis keyspace and cache invalidation matrix

All keys live in `redisKeys` inside `backend/src/framework/security/constants.ts`. Atomic consumption uses `GETDEL` (requires Redis >= 6.2).

| Key or pattern | Purpose | TTL | Invalidation or consumption |
| --- | --- | --- | --- |
| `ruoyi:session:<jti>` | Active online session payload (stores paired `refreshJti`) | Access JWT TTL | Logout or force-logout (O(1) `GET`, `revokeAccessSession` + paired `refreshJti` deletion) |
| `ruoyi:user_sessions:<tenantId>:<userId>` | Secondary Set index of active access `jti`s per user | Access JWT TTL | `SREM` on logout/force-logout/refresh, `DEL` on `revokeAllUserSessions` |
| `ruoyi:user_refresh:<tenantId>:<userId>` | Secondary Set index of active refresh `jti`s per user | Refresh JWT TTL | `SREM` on `consumeRefreshToken`, `DEL` on `revokeAllUserSessions` |
| `ruoyi:tenant_users:<tenantId>` | Secondary Set index of user IDs with active tokens in tenant | None (pruned on revocation) | `SREM` on user revocation, `DEL` on `revokeAllTenantSessions` |
| `ruoyi:blacklist:<jti>` | Revoked access token guard (also checked during refresh) | Remaining access TTL (min 60s) | Logout or force-logout |
| `ruoyi:refresh:<jti>` | Single-use refresh token metadata (indexed by `ruoyi:user_refresh:<tid>:<uid>`) | Refresh JWT TTL | Atomic `GETDEL` in `consumeRefreshToken`, force-logout, or password/disable revocation |
| `ruoyi:perm:<tenantId>:<userId>` | Serialized `AuthUserContext` | 300s | User profile/status/role/delete: `invalidateUserPermCache` |
| `ruoyi:perm:<tenantId>:*` | Tenant-wide permission caches | 300s | Role update/menu/data-scope/delete or tenant update/delete: `invalidateByPattern` |
| `ruoyi:perm:*` | All permission caches | 300s | Menu create/update/delete or tenant package update: `invalidateByPattern` |
| `ruoyi:dept:<tenantId>` | Cached active department list for data-scope & user listing | 300s | Dept create/update/delete or tenant delete: `invalidateTenantDeptCache` |
| `ruoyi:tenant_domain:<host>` | Cached hostname-to-tenantId mapping (caches `'0'` 60s on miss) | 300s / 60s | Tenant create/update/delete: `invalidateByPattern(tenantDomainPattern())` |
| `ruoyi:dict:<dictType>` | Cached dict data list | 600s | Dict type or dict data mutation: `redis.del(dictCache(type))` or `invalidateByPattern(redisKeys.dictPattern())` |
| `ruoyi:login_fail:<tenantId>:<username>` | Consecutive password failure counter | 900s (locks at 5) | Successful login (`clearLoginFailure`) |
| `ruoyi:captcha:<id>` | Math SVG captcha answer | 120s | Atomic `GETDEL` on verification |
| `ruoyi:totp_setup:<userId>` | Sealed temporary RFC 6238 TOTP secret during 2FA enrollment | 600s | Deleted after `POST /system/user/profile/totp/enable` |
| `ruoyi:totp_used:<userId>:<step>` | Consumed TOTP time-step counter preventing replay within window | 90s | Atomic `SET NX EX 90` on enable, login, and disable |
| `ruoyi:sse_ticket:<ticket>` | One-time SSE handshake identity | 30s | Atomic `GETDEL` on `GET /sse` handshake |
| `ruoyi:job_lock:<jobId>` | Distributed cron execution lock (`NX`, renewed by watchdog every TTL/3) | 60s (renewed) | Compare-and-delete Lua release after run or execution timeout |
| `ruoyi:job_tick:<jobId>:<sec>` | Per-second cron tick idempotency key (`NX`) | 10s | Prevents multi-replica duplicate runs on fast jobs |
| `ruoyi:channel:job_sync` | Redis Pub/Sub channel synchronizing cron schedule updates across instances | N/A | Published on job create/update/status/delete (`jobScheduler.syncJob`) |
| `ruoyi:channel:notify` | Redis Pub/Sub broadcast channel for multi-instance SSE | N/A | Published on `sseManager.publish` |

## 6. Error, file security, and response contracts

- Success envelope: `{ code: 0, data, msg: 'ok' }`, page payload `{ list, total }`.
- `BizError(code, msg, statusCode = 200)` defaults to HTTP `200` with non-zero `code`. Explicit HTTP status codes (`401`, `403`, `404`) are passed as the third argument when transport semantics require them.
- Reserved authentication business codes in `backend/src/modules/system/auth/routes.ts`:
  - `1002000000` invalid username or password
  - `1002000001` tenant not found
  - `1002000002` tenant disabled
  - `1002000003` tenant expired
  - `1002000004` login locked after repeated failures
  - `1002000005` missing or invalid captcha
  - `1002000006` user account disabled
  - `1002000007` two-factor authentication (TOTP) code required
  - `1002000008` invalid or already used two-factor (TOTP) code
- `globalErrorHandler` translates Zod validation errors to HTTP `400`, PostgreSQL `23505` (unique conflict) to HTTP `409`, PostgreSQL `23503` (foreign key) and `22P02` (invalid syntax) to HTTP `400`, and rate limit rejections to HTTP `429`.
- Secret sealing (`backend/src/framework/security/totp.ts`) encrypts `sys_user.totp_secret` and `infra_msg_channel.config_json` at rest with AES-256-GCM (key derived via HMAC-SHA256 from `FILE_SIGNING_SECRET` or `JWT_ACCESS_SECRET`), masks secrets as `'******'` in admin list APIs, and preserves existing sealed secrets when edit payloads omit them.
- File endpoints (`backend/src/modules/infra/file/routes.ts` and `backend/src/framework/storage/index.ts`) require `infra:file:create` for uploads (self-avatar upload uses `/admin-api/system/user/profile/avatar`). Returned file URLs carry tenant-scoped HMAC-SHA256 signatures (`tid`, `exp`, `sig` via `FILE_SIGNING_SECRET` or `JWT_ACCESS_SECRET`). Content downloads verify either a valid tenant signature or authenticated tenant match, enforce `deleted = false`, and emit `Cache-Control: private`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, and RFC 5987 `Content-Disposition: attachment` for active MIME types.
- Hidden configs (`infra_config.visible = false`) redact values in read responses and audit logs, preserve existing secrets when updated without a new value, and require an explicit non-empty value when changing `visible` from `false` to `true`.
- Platform admin retention (`backend/src/modules/system/user/routes.ts`) locks tenant `1` writes so the last active `super_admin` cannot be disabled, deleted, or stripped of `super_admin`.

## 7. Frontend runtime architecture

- **Transport and typed API client (`frontend/src/utils/request.ts` and `frontend/src/api/index.ts`).** All views and stores call Orval generated functions via `orvalMutator` and `unwrapApi()` from `frontend/src/api/index.ts`; only multipart uploads (`uploadMultipart`) and binary exports (`downloadBlob`) import from `frontend/src/utils/request.ts`. Request interceptor injects `Authorization` and `tenant-id`. Response interceptor unwraps `code === 0`, deduplicates error toasts within 1.5s, queues concurrent `401` requests behind one `POST /system/auth/refresh-token` call guarded against post-logout races, and on unrecoverable `401` resets `auth`, `permission`, `tagsView`, and `notify` stores plus `resetDynamicRoutes()` before redirecting to `/login`.
- **Dynamic routing (`frontend/src/router/guard.ts` and `frontend/src/router/index.ts`).** On first authenticated navigation, the guard calls `usePermissionStore().fetchPermissionInfo()`, registers every leaf menu (`type === 2`) via `registerDynamicRoutes()` resolving `menu.component` through `import.meta.glob('../views/**/*.vue')`, appends the catch-all 404 route last, and retries the original target with `{ path, query, hash, replace: true }`.
- **Permissions (`frontend/src/directives/permission.ts`).** Global `v-hasPermi` and `v-hasRole` directives remove DOM nodes when `permissionStore.hasPermission` or `hasRole` fails.
- **Realtime notifications (`frontend/src/store/modules/notify.ts`).** `connectSse()` calls `POST /system/notify/sse-ticket` and connects `EventSource` to `/admin-api/system/notify/sse?ticket=<ticket>` with exponential backoff reconnect up to 30s.

### React 19 + Ant Design v6 Frontend (`frontend-react/`)

Mirrors the same backend runtime contracts with React Router v7, Zustand v5, Ant Design v6, and `@ant-design/pro-components` v3:

- **Transport and typed API client (`frontend-react/src/utils/request.ts` and `frontend-react/src/api/index.ts`).** Same `orvalMutator`, `unwrapApi()`, `uploadMultipart`, `downloadBlob`, `401` single-flight refresh, and full store reset contract as Vue.
- **Dynamic routing (`frontend-react/src/router/index.tsx`).** `RequireAuth` loads `usePermissionStore().fetchPermissionInfo()`, generates `<Route>` entries from `menu.component` via `import.meta.glob('../views/**/*.tsx')`, and guards access with `RequirePermission`.
- **Permissions (`frontend-react/src/components/AuthGuard.tsx`).** `<AuthGuard perm="..." role="...">` conditionally renders controls based on `permissionStore`.
- **Realtime notifications (`frontend-react/src/store/notify.ts`).** Same ticket-based `EventSource` SSE handshake with exponential backoff reconnect up to 30s.
