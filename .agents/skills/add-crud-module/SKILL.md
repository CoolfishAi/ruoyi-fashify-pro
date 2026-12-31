---
name: add-crud-module
description: Add a new full-stack CRUD module or resource in ruoyi-fastify-pro across Drizzle schema, Fastify routes, RBAC seed, Vitest tests, Vue and React views, and Playwright E2E.
---

# Add CRUD module

Follow this sequence when adding a new business module under `backend/src/modules/<domain>/<module>/` and its matching view under `frontend/src/views/<domain>/<module>/`.

## 1. Define the table and migration

1. Decide ownership before writing columns:
   - Soft-deletable tenant-owned data: spread `tenantColumns` from `backend/src/framework/database/base-columns.ts`.
   - Join table without `deleted`: define explicit `tenantId` (do not pass to `tenantWhere()`).
   - Platform-global data: spread `baseColumns`.
2. Create `backend/src/modules/<domain>/<module>/schema.ts`.
3. Re-export the new schema from `backend/src/framework/database/schema.ts`.
4. Generate and apply the SQL migration by following `.agents/skills/db-migration-and-seed/SKILL.md`. Do not use `db:push`.

## 2. Implement backend routes

1. Create `backend/src/modules/<domain>/<module>/routes.ts` exporting a `FastifyPluginAsyncZod` plugin.
2. Guard every route with `preHandler`:
   - Standard tenant routes: `requirePermission('<domain>:<module>:<action>')`.
   - Platform-table or platform-only endpoints: `[requirePlatformAdmin(), requirePermission('<domain>:<module>:<action>')]`.
3. Filter queries with `tenantWhere()` (for `tenantColumns` tables), explicit `eq(table.tenantId, tenantId)` (for join tables without `deleted`), or `notDeletedWhere()` (for `baseColumns` tables) from `backend/src/framework/database/tenant-repository.ts`.
4. Apply `resolveDataScope` and `buildDataScopeSql` from `backend/src/framework/security/data-scope.ts` if the resource is scoped by department or owner.
5. Delete entity rows with `softDeleteValues()`. Physical `db.delete(...)` is blocked by `pnpm check:repo` outside the join-table allowlist.
6. Declare Zod `params`, `querystring`, `body`, and `response: { 200: okSchema(...) | pageSchema(...) }` from `backend/src/framework/response/schemas.ts`. Format all dates with `toIso()`.
7. Throw `new BizError(code, message, statusCode)` from `backend/src/framework/response/error-handler.ts` for business failures.
8. Add any new Redis key to `redisKeys` in `backend/src/framework/security/constants.ts`, clear affected caches per `docs/architecture.md`, and add any new secret field name to `SENSITIVE_KEYS` in `backend/src/framework/audit/operate-log-hook.ts`.
9. Register the route plugin in `APP_MODULES` inside `backend/src/framework/module-loader.ts` with prefix `/admin-api/<domain>/<module>`, and add the module row to `docs/architecture.md`.

## 3. Seed menus and permissions

1. Add the menu row (`type: 2`, `path: '/<domain>/<module>'`, `component: '<domain>/<module>/index'`) and button permission rows (`type: 3`, `<domain>:<module>:query|create|update|delete`) to `SEED_MENUS` in `backend/src/framework/database/seed.ts`.
2. Exclude platform-only menu IDs from default standard tenant package (`platformOnlyMenuIds`) when appropriate.
3. If you insert explicit `id` values into any new table in `seed.ts`, append that table name to `seededTables`.
4. Run `pnpm db:seed` twice to verify idempotency.

## 4. Add backend integration tests

1. Add or extend a test file under `backend/tests/`.
2. Cover happy-path CRUD, cross-tenant isolation (or non-platform-admin `403` rejection), validation failure (`400`), and duplicate conflict (`409`) when unique constraints exist.
3. Clean up created records so repeated runs of `pnpm test:backend` pass cleanly.

## 5. Build the frontend views (Vue and React)

`pnpm check:repo` requires every `type: 2` leaf in `SEED_MENUS` to exist in both `frontend/src/views/<component>.vue` and `frontend-react/src/views/<component>.tsx`.

### Vue (`frontend/`)

1. Start the backend on `127.0.0.1:3000`, regenerate typed OpenAPI clients with `pnpm --dir frontend gen:api`, and re-export the new tag module from `frontend/src/api/index.ts`.
2. Create `frontend/src/views/<domain>/<module>/index.vue` matching the `component` path in `SEED_MENUS`.
3. Call generated API functions from `@/api` via `unwrapApi(...)` (use `uploadMultipart` or `downloadBlob` from `frontend/src/utils/request.ts` only for binary/multipart endpoints), and reuse the shared hooks and components listed in `frontend/AGENTS.md`.
4. Gate create, edit, and delete buttons with `v-hasPermi` from `frontend/src/directives/permission.ts`. Do not hardcode the route in `frontend/src/layout/index.vue`.

### React (`frontend-react/`)

1. Regenerate typed OpenAPI clients with `pnpm --dir frontend-react gen:api` and re-export the new tag module from `frontend-react/src/api/index.ts`.
2. Create `frontend-react/src/views/<domain>/<module>/index.tsx` matching the `component` path in `SEED_MENUS`.
3. Build listings with `ProTable` and call generated API functions from `@/api` via `unwrapApi(...)`, reusing primitives listed in `frontend-react/AGENTS.md`.
4. Gate create, edit, and delete controls with `<AuthGuard perm="...">` from `frontend-react/src/components/AuthGuard.tsx`. Do not hardcode the route in `frontend-react/src/layout/index.tsx`.

## 6. Verify end to end

1. Add Playwright flows (cleaning up test records) and React unit tests as appropriate.
2. Run the full-stack checklist in `.agents/skills/verify-change/SKILL.md` (`pnpm verify`, `pnpm test:react`, `pnpm test:e2e`, and `pnpm test:e2e:react`).
