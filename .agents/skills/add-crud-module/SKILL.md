---
name: add-crud-module
description: Add a new full-stack CRUD module or resource in ruoyi-fastify-pro across Drizzle schema, Fastify routes, RBAC seed, Vitest tests, Vue view, and Playwright E2E.
---

# Add CRUD module

Follow this sequence when adding a new business module under `backend/src/modules/<domain>/<module>/` and its matching view under `frontend/src/views/<domain>/<module>/`.

## 1. Define the table and migration

1. Decide ownership before writing columns:
   - Tenant-owned business data: spread `tenantColumns` from `backend/src/framework/database/base-columns.ts`.
   - Platform-global data: spread `baseColumns`.
2. Create `backend/src/modules/<domain>/<module>/schema.ts`.
3. Re-export the new schema from `backend/src/framework/database/schema.ts`.
4. Generate and apply the SQL migration by following `.agents/skills/db-migration-and-seed/SKILL.md`. Do not use `db:push`.

## 2. Implement backend routes

1. Create `backend/src/modules/<domain>/<module>/routes.ts` exporting a `FastifyPluginAsyncZod` plugin.
2. Guard every route with `preHandler`:
   - Standard tenant routes: `requirePermission('<domain>:<module>:<action>')`.
   - Platform-table mutations: `[requirePlatformAdmin(), requirePermission('<domain>:<module>:<action>')]`.
3. Filter queries with `tenantWhere()` (for `tenantColumns` tables) or `notDeletedWhere()` (for `baseColumns` tables) from `backend/src/framework/database/tenant-repository.ts`.
4. Apply `resolveDataScope` and `buildDataScopeSql` from `backend/src/framework/security/data-scope.ts` if the resource is scoped by department or owner.
5. Delete entity rows with `softDeleteValues()`. Use physical deletes only for join tables inside transactions.
6. Declare Zod `params`, `querystring`, `body`, and `response: { 200: okSchema(...) | pageSchema(...) }` from `backend/src/framework/response/schemas.ts`. Format all dates with `toIso()`.
7. Throw `new BizError(code, message, statusCode)` from `backend/src/framework/response/error-handler.ts` for business failures.
8. If mutations affect auth context or dicts, clear the matching Redis keys from `backend/src/framework/security/constants.ts`. If request bodies introduce new secret field names, add them to `SENSITIVE_KEYS` in `backend/src/framework/audit/operate-log-hook.ts`.
9. Register the route plugin in `APP_MODULES` inside `backend/src/framework/module-loader.ts` with prefix `/admin-api/<domain>/<module>`.

## 3. Seed menus and permissions

1. Add the menu row (`type: 2`, `path: '/<domain>/<module>'`, `component: '<domain>/<module>/index'`) and button permission rows (`type: 3`, `<domain>:<module>:query|create|update|delete`) in `backend/src/framework/database/seed.ts` with `onConflictDoNothing()`.
2. Grant the new menu IDs to the default admin role and standard tenant package when applicable.
3. If you insert explicit `id` values into any new table in `seed.ts`, append that table name to `seededTables`.
4. Run `pnpm db:seed` twice to verify idempotency.

## 4. Add backend integration tests

1. Add or extend a test file under `backend/tests/`.
2. Cover happy-path CRUD, cross-tenant isolation (or non-platform-admin `403` rejection), validation failure (`400`), and duplicate conflict (`409`) when unique constraints exist.
3. Clean up created records so repeated runs of `pnpm test:backend` pass cleanly.

## 5. Build the frontend view

1. Create `frontend/src/views/<domain>/<module>/index.vue` matching the `component` path seeded in `sys_menu`.
2. Use `http.get<T>`, `http.post<T>`, `http.put<T>`, and `http.delete<T>` from `frontend/src/utils/request.ts` (single type argument).
3. Reuse `frontend/src/hooks/useTable.ts`, `frontend/src/hooks/useDict.ts`, `frontend/src/components/TableToolbar.vue`, `frontend/src/components/ProPagination.vue`, `frontend/src/components/DictTag.vue`, and `frontend/src/components/DictSelect.vue`.
4. Gate create, edit, and delete buttons with `v-hasPermi` from `frontend/src/directives/permission.ts`. Do not hardcode the route in `frontend/src/layout/index.vue`.

## 6. Verify end to end

1. Add a Playwright flow under `frontend/tests/e2e/` that cleans up its own test records.
2. Run the full-stack checklist in `.agents/skills/verify-change/SKILL.md` (`pnpm verify` plus `pnpm test:e2e`).
