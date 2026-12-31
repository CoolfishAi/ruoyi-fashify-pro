# Frontend Agent Guide

Read root `AGENTS.md` first. This file covers frontend invariants under `frontend/`.

## HTTP client and API contract

- Import `http`, `uploadMultipart`, `downloadBlob`, and `PageData` from `src/utils/request.ts`. Do not import raw `axios` in views or stores.
- `http.get<T>`, `http.post<T>`, `http.put<T>`, and `http.delete<T>` take **one** generic type argument (`T`) and unwrap `ApiEnvelope<T>` when `code === 0`. Do not pass legacy 2-argument forms like `request.get<any, T>`.
- `src/utils/request.ts` automatically attaches `Authorization: Bearer <accessToken>` and `tenant-id`, refreshes expired tokens once via `POST /system/auth/refresh-token`, and redirects to `/login` on unrecoverable `401`.
- OpenAPI types and functions are generated under `src/api/generated` via `orval.config.ts` (`orvalMutator`). Never hand-edit generated files; regenerate with `pnpm --dir frontend gen:api` against running `http://127.0.0.1:3000/docs/json` when backend OpenAPI schemas change. Hand-written calls use `http.<method><T>`.

## Routing, menus, and permissions

- `src/router/guard.ts` calls `usePermissionStore().fetchPermissionInfo()` once per session and registers leaf menus dynamically through `registerDynamicRoutes(info.menus)` in `src/router/index.ts`.
- `src/layout/index.vue` renders `permissionStore.menus`. Do not hardcode business menu items in layout components.
- Leaf menu `component` strings from backend seed must resolve to `src/views/<component>.vue` via `import.meta.glob('../views/**/*.vue')`.
- Hide unauthorized action controls with `v-hasPermi` or `v-hasRole` from `src/directives/permission.ts`, and mirror route-level permission strings in backend `sys_menu`.

## Realtime SSE and Vite proxy

- Realtime notifications are managed by `useNotifyStore().connectSse()` in `src/store/modules/notify.ts`, which requests `POST /system/notify/sse-ticket` and opens `EventSource` with `?ticket=`. Do not connect SSE with `?token=<jwt>`.
- `vite.config.ts` proxies `/admin-api` and `/health` to `http://127.0.0.1:3000`. Call `/health` or `/admin-api/...` directly; never use path traversal like `/admin-api/../health`.

## Shared UI primitives

- Reuse existing composables and components before inventing page-local duplicates: `src/hooks/useTable.ts`, `src/hooks/useDict.ts`, `src/components/DictTag.vue`, `src/components/DictSelect.vue`, `src/components/TableToolbar.vue`, `src/components/ProPagination.vue`, `src/components/IconPicker.vue`, `src/components/FileSpaceDialog.vue`.

## Typecheck, build, and Playwright E2E

- Run `pnpm --dir frontend typecheck` and `pnpm --dir frontend build` after view, store, or router changes.
- `playwright.config.ts` launches Vite on `127.0.0.1:5179` (`--strictPort`), expects the backend API at `127.0.0.1:3000`, and runs `setup` (`tests/e2e/global.setup.ts` saving `tests/e2e/.auth/admin.json`), `chromium` (authenticated specs), and `auth-flow` (`login.spec.ts`).
- E2E tests must create uniquely named records and delete or clean them up so repeated runs stay green.
