# Frontend-React Agent Guide

Read root `AGENTS.md` first. This file covers React frontend invariants under `frontend-react/`.

## Stack

- React 19, TypeScript, Vite 6, Ant Design v6, `@ant-design/pro-components` v3, React Router v7, Zustand v5, Tailwind CSS 3, Orval v8, Vitest v3.

## HTTP client and API contract

- All JSON API calls in views, stores, hooks, and components use Orval generated functions re-exported from `src/api/index.ts` wrapped with `unwrapApi(...)`.
- Import only `uploadMultipart`, `downloadBlob`, and `type PageData` from `src/utils/request.ts`. Importing raw `axios`, default `http`, or `apiRequest` outside `src/utils/request.ts` fails `pnpm lint`.
- `src/utils/request.ts` attaches `Authorization: Bearer <accessToken>` and `tenant-id`, refreshes expired tokens once via `POST /system/auth/refresh-token` (guarded against post-logout refresh races), and on unrecoverable `401` resets all four stores (`auth`, `permission`, `tagsView`, `notify`) and redirects to `/login`.
- OpenAPI types and functions are generated under `src/api/generated` via `orval.config.ts` (`orvalMutator`). Never hand-edit generated files; regenerate with `pnpm --dir frontend-react gen:api` against running `http://127.0.0.1:3000/docs/json` whenever backend OpenAPI schemas change, and export new tag modules from `src/api/index.ts`.

## Routing, menus, and permissions

- `src/router/index.tsx` loads permission info via `usePermissionStore().fetchPermissionInfo()` once per authenticated session, renders dynamic leaf routes resolved through `import.meta.glob('../views/**/*.tsx')`, and guards routes with `<RequireAuth>` and `<RequirePermission>`.
- `src/layout/index.tsx` renders `permissionStore.menus`. Do not hardcode business menu items in layout components.
- Leaf menu `component` strings seeded in `backend/src/framework/database/seed.ts` must resolve to both `frontend/src/views/<component>.vue` and `frontend-react/src/views/<component>.tsx` (`pnpm check:repo` checks both).
- Hide unauthorized controls with `<AuthGuard perm="..." role="...">` from `src/components/AuthGuard.tsx`, and mirror permission codes in backend `sys_menu`.

## Realtime SSE and Vite proxy

- Realtime notifications are managed by `useNotifyStore().connectSse()` in `src/store/notify.ts`, which requests `POST /system/notify/sse-ticket` and opens `EventSource` with `?ticket=`. Passing `?token=` to `/sse` fails `pnpm lint`.
- `vite.config.ts` runs dev server on `127.0.0.1:5174` and proxies `/admin-api` and `/health` to `http://127.0.0.1:3000`. Call `/health` or `/admin-api/...` directly; `/admin-api/..` path traversal fails `pnpm lint`.

## Shared UI primitives

- Reuse existing hooks and components before adding page-local copies: `src/hooks/useDict.ts`, `src/components/AuthGuard.tsx`, `src/components/DictTag.tsx`, `src/components/DictSelect.tsx`, `src/components/IconPicker.tsx`, `src/components/MenuIcon.tsx`, `src/components/FileSpaceDialog.tsx`, `src/components/CommandPalette.tsx`, `src/utils/feedback.ts`, `src/utils/format.ts`.
- Ant Design v6 API note: prefer `notification.info({ title, description })`, and use `ProTable` from `@ant-design/pro-components` for standard CRUD listings.

## Typecheck, test, lint, and build

- Run `pnpm --dir frontend-react typecheck`, `pnpm --dir frontend-react test`, `pnpm lint`, and `pnpm --dir frontend-react build` after view, store, or router changes.
