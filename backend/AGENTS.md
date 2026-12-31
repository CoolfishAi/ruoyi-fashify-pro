# Backend Agent Guide

Read root `AGENTS.md` first. This file covers backend invariants under `backend/`.

## Module structure and registration

- Keep modules flat: `src/modules/<domain>/<module>/schema.ts` and `routes.ts`. Add a helper file only when stateful runtime logic requires it (for example `src/modules/infra/job/scheduler.ts`).
- Export every module schema from `src/framework/database/schema.ts` and register every route plugin in `APP_MODULES` inside `src/framework/module-loader.ts`.

## Multi-tenancy, soft delete, and unique indexes

- `src/app.ts` seeds `AsyncLocalStorage` (`requestContext`) from header `tenant-id` on each request. `authenticate` in `src/framework/security/auth.ts` overwrites `tenantId`, `userId`, `username`, `deptId`, and `isPlatformAdmin` from verified JWT plus Redis/DB auth context.
- Tables spreading `tenantColumns` must query via `tenantWhere()` from `src/framework/database/tenant-repository.ts`. Join tables without `deleted` (`sys_user_role`, `sys_user_post`, `sys_role_menu`) cannot use `tenantWhere()`; filter explicitly by `eq(table.tenantId, tenantId)`.
- Tables spreading `baseColumns` query via `notDeletedWhere()`. Guard platform mutations and platform-only endpoints (`sys_tenant`, `sys_tenant_package`, `sys_menu`, `sys_dict_type`/`sys_dict_data` writes and cache refresh, `infra_config`, `infra_msg_channel`, `infra_msg_template`, all `/infra/job/*` reads and writes, `/infra/codegen/*`, `/infra/monitor/{server,redis}`) with `requirePlatformAdmin()`.
- Platform super admin is strictly `tenantId === 1 && roles.includes('super_admin')`. Retain at least one active platform admin (never allow deleting, disabling, or stripping `super_admin` from the last active platform admin). Non-platform tenants with missing, disabled, or empty tenant packages fail closed (`allowedMenuIds = []`).
- Entity tables never hard-delete; update with `softDeleteValues()`. Physical `db.delete(...)` is restricted to join tables and append-only log retention cleanup (`infraOperateLog`, `infraLoginLog`, `infraJobLog`, `infraMsgLog`; `pnpm check:repo` enforces the allowlist).
- Unique indexes on `sys_user`, `sys_role`, `sys_post`, `sys_dict_type`, `infra_config`, and `infra_job` are full indexes without `WHERE deleted = false`. Soft-deleted rows hold unique keys; `globalErrorHandler` maps PostgreSQL `23505` to HTTP `409`.

## Auth, data scope, and Redis

- Use `authenticate`, `requirePermission('domain:resource:action')`, and `requirePlatformAdmin()` in route `preHandler`.
- Apply row-level data scope with `resolveDataScope(request.authUser!)` and `buildDataScopeSql(...)` from `src/framework/security/data-scope.ts` on dept-owned resources.
- Define all Redis keys in `redisKeys` inside `src/framework/security/constants.ts`; never hardcode `'ruoyi:*'` literals elsewhere (`pnpm check:repo` enforces this).
- Single-use tokens (refresh token, captcha, SSE ticket) consume via atomic `redis.getdel` (requires Redis >= 6.2). Force-logout revokes both access `jti` blacklist and paired `refreshJti`. Clear permission and dict caches on every auth/RBAC/tenant/dict mutation per `docs/architecture.md`.

## Validation, responses, audit, files, and SSE

- Type every route plugin as `FastifyPluginAsyncZod`, declare Zod `params`/`querystring`/`body`/`response` (`okSchema` or `pageSchema`), format dates with `toIso()`, and throw `BizError` for domain rejections.
- `registerOperateLogHook` in `src/framework/audit/operate-log-hook.ts` logs mutating `/admin-api/*` requests except login and refresh, defaults unauthenticated `tenantId` to `1`, redacts keys listed in `SENSITIVE_KEYS` case-insensitively across payload and query string, and wraps overlong payloads in `{ truncated: true, preview }`. Add any new secret field name (lowercase) to `SENSITIVE_KEYS`.
- File uploads require `infra:file:create` (except self-avatar upload `/admin-api/system/user/profile/avatar`). File URLs returned to clients are HMAC-SHA256 tenant-signed (`signFileContentUrl` using `FILE_SIGNING_SECRET` or `JWT_ACCESS_SECRET`), and content downloads verify signature or authenticated tenant access, `deleted = false`, `Cache-Control: private`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, and RFC 5987 `Content-Disposition: attachment` for active MIME types. Never sign arbitrary user-supplied paths without verifying tenant ownership first.
- Hidden configs (`visible = false`) mask values in read responses and audit logs, preserve existing secret values when edited with omitted/blank `value`, and require an explicit non-empty `value` when toggling `visible` from `false` to `true`. Likewise, `sys_user.totp_secret` and `infra_msg_channel.config_json` seal at rest with AES-256-GCM (`src/framework/security/totp.ts`) and mask in list responses.
- Every `process.env.<VAR>` read in `backend/src/` (except `NODE_ENV`) must be documented in `backend/.env.example` (`pnpm check:repo` enforces this).
- SSE auth uses 30-second one-time Redis tickets (`POST /admin-api/system/notify/sse-ticket`, then `GET /admin-api/system/notify/sse?ticket=...`). Never accept JWTs in query strings.

## Database seed and tests

- Start backend from `backend/` (`pnpm --dir backend dev` or `pnpm --dir backend start`) so `dotenv/config` reads `backend/.env` and local uploads stay under `backend/uploads`.
- Every table inserted with explicit `id` in `src/framework/database/seed.ts` (including `SEED_MENUS` upserts) must be in `seededTables`, and every `type: 2` menu `component` must exist under `frontend/src/views/`.
- `vitest.config.ts` sets `NODE_ENV: 'test'` and `fileParallelism: false` against real PostgreSQL (`5433`) and Redis (`6379`). In `NODE_ENV=test`, `src/app.ts` skips `pool.end()` on `app.close()`, `sseManager.attachPubSub`, and `jobScheduler.start`. Clean up records your test creates.
