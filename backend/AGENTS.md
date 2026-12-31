# Backend Agent Guide

Read root `AGENTS.md` first. This file covers backend invariants under `backend/`.

## Module structure and registration

- Keep modules flat: `src/modules/<domain>/<module>/schema.ts` and `routes.ts`. Add a helper file only when stateful runtime logic requires it (for example `src/modules/infra/job/scheduler.ts`).
- Export every module schema from `src/framework/database/schema.ts`.
- Register every module route plugin in `APP_MODULES` inside `src/framework/module-loader.ts`. `src/app.ts` loops over `APP_MODULES` and should not hardcode individual module imports.

## Multi-tenancy, soft delete, and unique indexes

- `src/app.ts` seeds `AsyncLocalStorage` (`requestContext`) from the `tenant-id` header on every request. `authenticate` in `src/framework/security/auth.ts` overwrites `tenantId`, `userId`, `username`, `deptId`, and `isPlatformAdmin` from verified JWT plus Redis/DB auth context.
- Tenant-scoped tables (12 tables using `tenantColumns`) must query with `tenantWhere()` from `src/framework/database/tenant-repository.ts`.
- Platform tables (8 tables using `baseColumns`) must query with `notDeletedWhere()`. Protect platform mutations (`sys_tenant`, `sys_tenant_package`, `sys_menu`, `infra_config`, `infra_job`) with `requirePlatformAdmin()`.
- Platform super admin is strictly `tenantId === 1 && roles.includes('super_admin')`.
- Entity tables never hard-delete; update with `softDeleteValues()`. Only join tables (`sys_user_role`, `sys_user_post`, `sys_role_menu`) hard-delete inside replacement transactions.
- Unique indexes on `sys_user`, `sys_role`, `sys_post`, `sys_dict_type`, `infra_config`, and `infra_job` are full indexes without `WHERE deleted = false`. Soft-deleted rows keep holding unique keys; `globalErrorHandler` maps PostgreSQL `23505` to HTTP `409`.

## Auth, data scope, and Redis cache invalidation

- Use `authenticate`, `requirePermission('domain:resource:action')`, and `requirePlatformAdmin()` in route `preHandler`.
- Apply row-level data scope with `resolveDataScope(request.authUser!)` and `buildDataScopeSql(...)` from `src/framework/security/data-scope.ts` on dept-owned listings (such as users).
- All Redis keys live in `redisKeys` inside `src/framework/security/constants.ts` under the `ruoyi:*` prefix.
- Mandatory cache invalidation rules:
  - User status, dept, role, or profile changes: `invalidateUserPermCache(app.redis, tenantId, userId)`.
  - Role or tenant updates and deletes: `invalidateByPattern(app.redis, redisKeys.permTenantPattern(tenantId))`.
  - Menu or tenant package changes: `invalidateByPattern(app.redis, redisKeys.permAllPattern())`.
  - Dict type or dict data changes: `app.redis.del(redisKeys.dictCache(dictType))`.

## Validation, responses, audit, and SSE

- Type every route plugin as `FastifyPluginAsyncZod`. Declare Zod `params`, `querystring`, `body`, and `response: { 200: okSchema(...) | pageSchema(...) }` so OpenAPI `/docs/json` stays accurate.
- Format all `Date` fields with `toIso()` from `src/framework/response/schemas.ts`.
- Throw `new BizError(code, msg, statusCode = 200)` for domain rejections.
- `registerOperateLogHook` in `src/framework/audit/operate-log-hook.ts` logs all mutating `/admin-api/*` requests except login and refresh, redacting `password`, `oldPassword`, `newPassword`, `refreshToken`, `accessToken`, and `secret`. Do not add new secret field names without adding them to `SENSITIVE_KEYS`.
- SSE auth uses 30-second one-time Redis tickets (`POST /admin-api/system/notify/sse-ticket`, then `GET /admin-api/system/notify/sse?ticket=...`). Never accept JWTs in SSE query strings.

## Database seed and tests

- Every table inserted with explicit `id` in `src/framework/database/seed.ts` must be listed in `seededTables` so `setval` aligns the PostgreSQL serial sequence.
- `vitest.config.ts` sets `NODE_ENV: 'test'` and `fileParallelism: false` against real PostgreSQL (`5433`) and Redis (`6379`).
- In `NODE_ENV=test`, `src/app.ts` skips `pool.end()` on `app.close()`, `sseManager.attachPubSub`, and `jobScheduler.start` cron timers. Clean up records your test creates so suites remain idempotent.
