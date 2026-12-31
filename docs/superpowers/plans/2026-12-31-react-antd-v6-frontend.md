# React + Ant Design v6 Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a full-parity React 19 + Ant Design v6 (`antd@6`, `@ant-design/pro-components@3`) admin frontend under `frontend-react/` inspired by Ant Design Pro (`preview.pro.ant.design/welcome`), coexisting cleanly with Vue `frontend/` and deployable independently per framework (`vue`, `react`, or `both`).

**Architecture:** `frontend-react/` is a standalone pnpm package (no pnpm workspace) mirroring `frontend/`'s Vite + TypeScript + Orval + Playwright toolchain. It uses `ProLayout` (`mix`/`side`/`top`), `ConfigProvider` (`cssVar` + `<AntdApp>` feedback bridge), declarative React Router 7 dynamic leaf routes driven by `GET /admin-api/system/auth/get-permission-info`, and 6 Zustand stores mirroring the Vue runtime contracts (single-flight 401 refresh with logout race guard, SSE `?ticket=` with exponential backoff, dict cache invalidation, TagsView refresh versions).

**Tech Stack:** React 19, TypeScript ~5.7, Vite 6 (`@vitejs/plugin-react@^5.2`), React Router 7, Zustand 5, `antd@^6.7.5`, `@ant-design/icons@^6.3.4`, `@ant-design/pro-components@^3.0.0`, Tailwind CSS 3 (`preflight: false`), Axios 1.7, Orval 8.57, Dayjs, Vitest 3, Playwright 1.50.

**Spec:** [docs/superpowers/specs/2026-12-31-react-antd-v6-frontend-design.md](file:///d:/CoolfishAi/ruoyi-fastify-pro/docs/superpowers/specs/2026-12-31-react-antd-v6-frontend-design.md)

## Global Constraints

- Standalone pnpm package at `frontend-react/` with its own `package.json` and `pnpm-lock.yaml`; do NOT convert the repository into a pnpm workspace.
- Version floors: `react@^19.3.1`, `react-dom@^19.3.1`, `antd@^6.7.5`, `@ant-design/icons@^6.3.4`, `@ant-design/pro-components@^3.0.0`, `vite@^6.1.0`, `@vitejs/plugin-react@^5.2.0` (Vite 6 compatible; do NOT install `@vitejs/plugin-react@6`), `orval@^8.57.0`. Never install `@ant-design/v5-patch-for-react-19`.
- Ports: React dev `127.0.0.1:5174`, React Playwright E2E `127.0.0.1:5180` (`--strictPort`); Vue keeps `5173` / `5179` unchanged.
- All JSON API calls outside `frontend-react/src/utils/request.ts` MUST use Orval-generated clients re-exported from `@/api` wrapped with `unwrapApi(...)`; only `uploadMultipart`, `downloadBlob`, and `type PageData` may be imported from `@/utils/request`.
- Realtime SSE MUST request a ticket via `POST /admin-api/system/notify/sse-ticket` and open `EventSource` with `?ticket=`; never pass `?token=` and never traverse `/admin-api/..`.
- Shared DB contract: `sys_menu.component` (`system/user/index`) MUST map to `frontend-react/src/views/<component>.tsx`, and `sys_menu.icon` MUST bidirectionally support all 35 canonical Element Plus icon names from `ICON_PRESETS`.
- Feedback in non-React modules (`request.ts`, `notify.ts`) MUST route through the `App.useApp()` bridge (`src/utils/feedback.ts`), never static Antd `message`/`notification`.
- Git safety: The working tree may contain pre-existing user changes; EVERY commit step MUST stage ONLY the explicit file paths touched by that task (never `git add .` or `git add -A`) and follow the repo gitmoji format `<emoji> <type>(<模块>)：<中文说明>`.

## Review Focus

1. **React 19 StrictMode double-effect & post-logout 401 refresh race:** Concurrent 401s must share one refresh call, a refresh resolving after logout must return `stale` without restoring tokens or toasting, `fetchPermissionInfo()` must deduplicate concurrent invocations, and `connectSse()` must discard stale `connectionSeq` callbacks after disconnect. *(Pinned in Task 2 tests)*
2. **Cross-frontend DB icon keys & legacy `localStorage['app.size']` compatibility:** All 35 `ICON_PRESETS` (including all 17 `SEED_MENUS` icons) must resolve cleanly to `@ant-design/icons` with `AppstoreOutlined` fallback for unknown names; persisted Vue `localStorage['app.size'] === 'default'` must normalize to `'middle'` for Antd v6 `ConfigProvider`. *(Pinned in Task 2 & Task 3 tests)*
3. **Unauthenticated deep-link reload & missing-permission direct URL access:** Direct visits to `/infra/monitor` while logged out must redirect to `/login?redirect=%2Finfra%2Fmonitor` and return after login; authenticated refresh on a dynamic leaf route must wait for `permissionStore.loaded` before evaluating catch-all 404; unauthorized routes must render `/403`. *(Pinned in Task 4 & Task 11 E2E)*
4. **Hidden config secret preservation & protected-entity UI locks:** Editing an `infra_config` with `visible === false` and blank input must omit `value` from the update payload; user `id === 1`, role `code === 'super_admin'`, root dept (`parentId === 0`), tenant `id === 1`, and package `id === 1` must keep destructive controls disabled. *(Pinned in Task 8 unit test & Task 5/6/7/11 E2E)*
5. **Repo guardrails & multi-framework deployment integrity:** `pnpm check:repo`, `pnpm typecheck`, `pnpm lint` (enforcing `no-restricted-imports` & `no-restricted-syntax` on `frontend-react/`), `pnpm test:backend` (5-file codegen output), `pnpm build`, and `docker compose -f docker-compose.prod.yml config` (`vue`, `react`, `dual`) must all pass without breaking Vue E2E. *(Pinned in Task 10 & Task 11 verification)*

---

### Task 1: Package Scaffold, Backend CORS Expansion & Orval OpenAPI Client

**Files:**
- Create: `frontend-react/package.json`
- Create: `frontend-react/tsconfig.json`, `frontend-react/tsconfig.app.json`, `frontend-react/tsconfig.node.json`
- Create: `frontend-react/vite.config.ts`, `frontend-react/vitest.config.ts`, `frontend-react/orval.config.ts`
- Create: `frontend-react/tailwind.config.js`, `frontend-react/postcss.config.js`, `frontend-react/index.html`, `frontend-react/src/styles/index.css`
- Create: `frontend-react/src/utils/request.ts` (minimal `orvalMutator` stub so `gen:api` and typecheck compile cleanly; full interceptor logic comes in Task 2)
- Create: `frontend-react/src/api/index.ts` (re-exporting all 19 generated tag modules + `unwrapApi`)
- Generate: `frontend-react/src/api/generated/**` (via `pnpm --dir frontend-react gen:api`)
- Modify: `backend/src/app.ts:96-99` (default `CORS_ORIGIN` adds `5174` and `5180`)
- Modify: `backend/.env.example:16` (document updated `CORS_ORIGIN`)

**Interfaces:**
- Produces:
  - `frontend-react/src/api/index.ts`: all Orval functions from 19 tag modules + `unwrapApi<T>(promise: Promise<{ data: T | null }>): Promise<T>`
  - `frontend-react/src/utils/request.ts`: initial `orvalMutator<T>(config: AxiosRequestConfig, options?: AxiosRequestConfig): Promise<T>`

- [ ] **Step 1: Expand backend default CORS origins for React dev/E2E ports**

In `backend/src/app.ts` and `backend/.env.example`, append `http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:5180` to the default `CORS_ORIGIN` list.

- [ ] **Step 2: Create `frontend-react/` package and build configuration files**

Create:
- `frontend-react/package.json` with scripts `dev` (`vite`), `build` (`tsc -b && vite build`), `preview` (`vite preview`), `typecheck` (`tsc --noEmit -p tsconfig.app.json`), `test` (`vitest run`), `gen:api` (`orval`), `test:e2e` (`playwright test`), and exact dependencies pinned in Global Constraints (`react`, `react-dom`, `react-router-dom`, `zustand`, `antd@^6.7.5`, `@ant-design/icons@^6.3.4`, `@ant-design/pro-components@^3.0.0`, `axios@^1.7.9`, `dayjs@^1.11.23`, plus Vite 6, `@vitejs/plugin-react@^5.2.0`, Tailwind 3, Orval 8.57, Vitest 3, `@testing-library/react@^16.3.0`, `jsdom`, Playwright 1.50).
- `tsconfig.json` / `tsconfig.app.json` / `tsconfig.node.json` with `"@/*": ["./src/*"]`, `"jsx": "react-jsx"`, strict mode enabled.
- `vite.config.ts`: port `5174`, host `127.0.0.1`, proxy `/admin-api` and `/health` to `process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:3000'`, `manualChunks` splitting `react-vendor`, `antd-core`, `antd-icons`, `pro-components`.
- `vitest.config.ts`: `environment: 'jsdom'`, alias `@` -> `./src`, include `tests/unit/**/*.test.{ts,tsx}`.
- `tailwind.config.js`: `darkMode: 'class'`, `corePlugins: { preflight: false }`, content `['./index.html', './src/**/*.{ts,tsx}']`.
- `postcss.config.js`, `index.html` (`lang="zh-CN"`, title `RuoYi-Fastify-Pro`), `src/styles/index.css` (`@tailwind utilities;`, `#route-progress-bar`, dark scrollbar & ProLayout adjustments).
- `orval.config.ts` identical to `frontend/orval.config.ts` (`ORVAL_INPUT || 'http://127.0.0.1:3000/docs/json'`, `tags-split`, `axios-functions`, `orvalMutator`).

- [ ] **Step 3: Install `frontend-react` dependencies**

Run: `pnpm --dir frontend-react install`
Expected: Clean install with zero peer-dependency errors on `antd@6` + `@ant-design/pro-components@3` + `react@19` + `vite@6`, creating `frontend-react/pnpm-lock.yaml`.

- [ ] **Step 4: Generate OpenAPI client and wire `src/api/index.ts`**

Create minimal `frontend-react/src/utils/request.ts` exporting `orvalMutator`, verify backend OpenAPI JSON is reachable at `http://127.0.0.1:3000/docs/json` (or temporarily dump OpenAPI JSON from `buildApp()` to a scratch file and pass `ORVAL_INPUT`), then run:
Run: `pnpm --dir frontend-react gen:api`
Expected: Generates all 19 Chinese-tag client modules + `model/` under `frontend-react/src/api/generated/`.
Create `frontend-react/src/api/index.ts` re-exporting all 19 tag modules and `unwrapApi`.

- [ ] **Step 5: Verify scaffold typechecks**

Run: `pnpm --dir frontend-react typecheck`
Expected: Exit code `0`, zero TypeScript errors.

- [ ] **Step 6: Commit Task 1**

```bash
git add backend/src/app.ts backend/.env.example frontend-react/package.json frontend-react/pnpm-lock.yaml frontend-react/tsconfig*.json frontend-react/vite.config.ts frontend-react/vitest.config.ts frontend-react/orval.config.ts frontend-react/tailwind.config.js frontend-react/postcss.config.js frontend-react/index.html frontend-react/src/styles/index.css frontend-react/src/utils/request.ts frontend-react/src/api
git commit -m "✨ feat(frontend-react)：初始化 React 19 + Ant Design v6 工程骨架与 OpenAPI 客户端"
```

---

### Task 2: HTTP Client, Feedback Bridge & 6 Zustand Stores (TDD)

**Files:**
- Create: `frontend-react/src/utils/feedback.ts`
- Create: `frontend-react/src/utils/format.ts`
- Create: `frontend-react/src/router/navigation.ts`
- Modify: `frontend-react/src/utils/request.ts`
- Create: `frontend-react/src/store/app.ts`
- Create: `frontend-react/src/store/auth.ts`
- Create: `frontend-react/src/store/permission.ts`
- Create: `frontend-react/src/store/dict.ts`
- Create: `frontend-react/src/store/notify.ts`
- Create: `frontend-react/src/store/tagsView.ts`
- Test: `frontend-react/tests/unit/runtime.test.ts`

**Interfaces:**
- Consumes: `@/api` (`postAdminApiSystemAuthLogout`, `getAdminApiSystemAuthGetPermissionInfo`, `getAdminApiSystemDictDataListByType`, `getAdminApiSystemNotifyMyList`, `getAdminApiSystemNotifyUnreadCount`, `putAdminApiSystemNotifyMarkRead`, `putAdminApiSystemNotifyMarkAllRead`, `postAdminApiSystemNotifySseTicket`, `unwrapApi`)
- Produces:
  - `src/utils/feedback.ts`: `registerFeedback(api: { message: MessageInstance; notification: NotificationInstance; modal: HookAPI })`, `getFeedback()`, `showErrorToast(msg: string)` (1500ms per-message dedup), `resetToastDedup()` (for tests)
  - `src/utils/format.ts`: `formatDateTime(iso?: string | null): string`, `formatFileSize(bytes: number): string`, `formatUptime(seconds: number): string`
  - `src/router/navigation.ts`: `registerNavigator(fn: NavigateFunction)`, `navigateTo(to: string, options?: { replace?: boolean })`, `getCurrentFullPath(): string`
  - `src/utils/request.ts`: `ApiEnvelope<T>`, `PageData<T>`, `orvalMutator`, `downloadBlob`, `uploadMultipart`, `showErrorToast`
  - `src/store/app.ts`: `THEME_COLORS`, `AppLayoutMode = 'mix' | 'side' | 'top'`, `AppComponentSize = 'small' | 'middle' | 'large'`, `useAppStore` (`collapsed`, `dark`, `primaryColor`, `size`, `layout`, `showTagsView`, `settingsOpen`, `commandOpen`, setters & `toggleDark`, `toggleCollapsed`, `applyTheme`)
  - `src/store/auth.ts`: `AuthUserProfile`, `useAuthStore` (`accessToken`, `refreshToken`, `expiresTime`, `tenantId`, `user`, `setTenantId`, `setTokens`, `setUser`, `clearLocalState`, `logout`, `getDisplayName`)
  - `src/store/permission.ts`: `MenuNode`, `usePermissionStore` (`roles`, `permissions`, `menus`, `loaded`, `fetchPermissionInfo`, `hasPermission`, `hasRole`, `reset`)
  - `src/store/dict.ts`: `DictItem`, `useDictStore` (`dictMap`, `version`, `loadDict`, `invalidate`)
  - `src/store/notify.ts`: `NotifyMessage`, `useNotifyStore` (`messages`, `unreadCount`, `connected`, `fetchMessages`, `markRead`, `markAllRead`, `connectSse`, `disconnectSse`, `reset`)
  - `src/store/tagsView.ts`: `VisitedTab`, `HOME_TAB`, `useTagsViewStore` (`visitedViews`, `refreshVersions`, `getRefreshVersion`, `addView`, `delView`, `delOthers`, `delAll`, `triggerRefresh`, `reset`)

- [ ] **Step 1: Write failing unit tests in `frontend-react/tests/unit/runtime.test.ts`**

Test cases pinning Review Focus #1 and #2:
1. `useAppStore` normalizes legacy `localStorage['app.size'] = 'default'` to `'middle'`, persists `dark`, and toggles `document.documentElement.classList.contains('dark')`.
2. `usePermissionStore.fetchPermissionInfo()` deduplicates two simultaneous calls into 1 API invocation; `hasPermission` grants on `*:*:*`, `super_admin`, matching string, or matching array item, and denies otherwise.
3. `useTagsViewStore` pins `/dashboard` (`affix: true`), refuses to close affix, removes non-affix tabs and returns adjacent fallback tab, and increments `refreshVersions[fullPath]` on `triggerRefresh`.
4. `useNotifyStore.connectSse()` calls `POST /sse-ticket`, opens `EventSource` with `?ticket=<encoded>`, caps incoming `notify` messages at 30, ignores late ticket resolution after `disconnectSse()`, and schedules 2000ms -> 4000ms exponential backoff on `onerror` (capped at 30_000ms).
5. `request.ts` 401 refresh: deduplicates two parallel 401 requests into one `/system/auth/refresh-token` call and replays both with the new token; when `localStorage['refreshToken']` is cleared mid-refresh (post-logout race), returns `stale` without restoring tokens or calling `showErrorToast`.

- [ ] **Step 2: Run unit tests to verify they fail**

Run: `pnpm --dir frontend-react test`
Expected: FAIL because store/util modules do not exist yet.

- [ ] **Step 3: Implement `feedback.ts`, `format.ts`, `navigation.ts`, full `request.ts`, and all 6 Zustand stores**

Key details from spec:
- `request.ts`: exact single-flight `isRefreshing`/`refreshWaiters` state machine (`ok` | `stale` | `failed`), 800ms `isRedirecting401` guard clearing `auth`/`permission`/`tagsView`/`notify` and calling `navigateTo('/login?redirect=...')`, `downloadBlob` JSON-error detection & `content-disposition` parsing, `uploadMultipart` `FormData('file')`.
- `app.ts`: `THEME_COLORS` includes Ant Design 拂晓蓝 `#1677ff` plus all 5 Vue presets (`#2563eb`, `#059669`, `#4f46e5`, `#d97706`, `#e11d48`), default `#1677ff`, default `layout: 'mix'`.
- `permission.ts`: store module-level `inflightPermPromise` cleared in `finally` and on `reset()`.
- `dict.ts`: module-level `inflight` Map deduplicating concurrent `loadDict(dictType)` calls; `invalidate(dictType?)` deletes key or clears map and increments `version`.
- `notify.ts`: `connectionSeq` race guard, `activeConnectSeq`, `retryAttempt`, `Math.min(30_000, 2000 * 2 ** retryAttempt)` reconnect timer, calls `getFeedback().notification.info(...)` on `'notify'` event.

- [ ] **Step 4: Run unit tests and typecheck to verify pass**

Run: `pnpm --dir frontend-react test && pnpm --dir frontend-react typecheck`
Expected: All tests in `runtime.test.ts` PASS, typecheck exits `0`.

- [ ] **Step 5: Commit Task 2**

```bash
git add frontend-react/src/utils frontend-react/src/router/navigation.ts frontend-react/src/store frontend-react/tests/unit/runtime.test.ts
git commit -m "✨ feat(frontend-react)：实现请求拦截器、反馈桥接与 6 个 Zustand 状态库"
```

---

### Task 3: Shared UI Primitives, Icon Compatibility Bridge & `useDict` (TDD)

**Files:**
- Create: `frontend-react/src/hooks/useDict.ts`
- Create: `frontend-react/src/components/MenuIcon.tsx`
- Create: `frontend-react/src/components/IconPicker.tsx`
- Create: `frontend-react/src/components/AuthGuard.tsx`
- Create: `frontend-react/src/components/DictTag.tsx`
- Create: `frontend-react/src/components/DictSelect.tsx`
- Create: `frontend-react/src/components/FileSpaceDialog.tsx`
- Create: `frontend-react/src/components/CommandPalette.tsx`
- Test: `frontend-react/tests/unit/components.test.ts`

**Interfaces:**
- Consumes: `useDictStore`, `usePermissionStore`, `useAppStore`, `@/api` (`getAdminApiInfraFileFolders`, `getAdminApiInfraFilePage`, `unwrapApi`), `@/utils/request` (`uploadMultipart`), `src/utils/format.ts` (`formatFileSize`)
- Produces:
  - `useDict(dictType: string): { options: DictItem[]; getItem: (value: string | number | boolean | null | undefined) => DictItem | undefined }`
  - `ICON_PRESETS: readonly string[]` (exact 35 canonical keys from Vue `IconPicker.vue`) & `MenuIcon: React.FC<{ name?: string | null; className?: string }>`
  - `IconPicker: React.FC<{ value?: string; onChange?: (value: string) => void }>` (Antd Form-compatible `value`/`onChange`!)
  - `AuthGuard: React.FC<{ perm?: string | string[]; role?: string | string[]; fallback?: React.ReactNode; children: React.ReactNode }>`
  - `DictTag: React.FC<{ type: string; value: string | number | boolean | null | undefined }>`
  - `DictSelect: React.FC<{ type: string; value?: string | number; onChange?: (val: string | number | undefined) => void; valueType?: 'number' | 'string'; placeholder?: string; allowClear?: boolean; style?: React.CSSProperties; className?: string }>`
  - `FileSpaceDialog: React.FC<{ open: boolean; defaultFolder?: string; onClose: () => void; onSelect: (item: FileSpaceItem) => void }>`
  - `CommandPalette: React.FC` (global `Ctrl+K`/`Cmd+K`/`Esc`, `.command-palette-dialog` wrapper class, searches `首页大盘`, `个人中心`, and dynamic `type === 2` menus)

- [ ] **Step 1: Write failing unit tests in `frontend-react/tests/unit/components.test.ts`**

Test cases pinning Review Focus #2:
1. `ICON_PRESETS` contains all 35 canonical keys including all 17 `SEED_MENUS` icons (`Setting`, `Cpu`, `User`, `Avatar`, `Menu`, `OfficeBuilding`, `Postcard`, `Collection`, `Suitcase`, `Bell`, `Connection`, `Tools`, `Document`, `FolderOpened`, `Timer`, `MagicStick`, `Monitor`).
2. `resolveMenuIconComponent(name)` returns a valid component for every entry in `ICON_PRESETS`, and returns `AppstoreOutlined` (never `undefined`) for unknown/empty names.
3. `mapDictColor(colorType)` maps `primary -> 'processing'`, `success -> 'success'`, `warning -> 'warning'`, `danger -> 'error'`, `info -> 'default'`, and falls back to `'default'`.

- [ ] **Step 2: Run unit tests to verify they fail**

Run: `pnpm --dir frontend-react test`
Expected: FAIL on missing `MenuIcon` / `DictTag` exports.

- [ ] **Step 3: Implement `useDict` and all 7 shared components**

Key details:
- `MenuIcon.tsx`: export `ICON_PRESETS`, `resolveMenuIconComponent`, and `<MenuIcon />`.
- `IconPicker.tsx`: Antd `Popover` (`width: 340`) over read-only `Input` (`placeholder="选择菜单图标"`), prefix `<MenuIcon name={value || 'Grid'} />`, keyword filter, 5-column grid clicking calls `onChange?.(name)` and closes popover.
- `FileSpaceDialog.tsx`: 760px Antd `Modal` (`title="文件空间选择"`), folder select (`全部分组` + API folders), filename search, upload button gated by `<AuthGuard perm="infra:file:create">` calling `uploadMultipart('/infra/file/upload', file, { folder })` and auto-selecting uploaded item, 4-column card grid (16 items, image preview or file icon, name, KB size), confirm button `选择该文件` disabled until an item is selected.
- `CommandPalette.tsx`: Antd `Modal` (`className="command-palette-dialog"`, `width={520}`, `footer={null}`, `closable={false}`, centered) with input `placeholder="输入菜单名称或路径快速跳转 (Esc 关闭)"`, empty state `未找到匹配菜单`, clicking an item navigates via `useNavigate()` and closes.

- [ ] **Step 4: Run unit tests and typecheck to verify pass**

Run: `pnpm --dir frontend-react test && pnpm --dir frontend-react typecheck`
Expected: All tests PASS, typecheck exits `0`.

- [ ] **Step 5: Commit Task 3**

```bash
git add frontend-react/src/hooks/useDict.ts frontend-react/src/components frontend-react/tests/unit/components.test.ts
git commit -m "✨ feat(frontend-react)：实现共享组件、字典 Hook 与 35 图标双向映射"
```

---

### Task 4: ProLayout Shell, Theme Provider, Dynamic Router, Login, Welcome Dashboard, Profile & Error Views

**Files:**
- Create: `frontend-react/src/layout/NotifyBell.tsx`
- Create: `frontend-react/src/layout/SettingsDrawer.tsx`
- Create: `frontend-react/src/layout/TagsView.tsx`
- Create: `frontend-react/src/layout/index.tsx`
- Create: `frontend-react/src/router/index.tsx`
- Create: `frontend-react/src/App.tsx`
- Create: `frontend-react/src/main.tsx`
- Create: `frontend-react/src/views/login/index.tsx`
- Create: `frontend-react/src/views/dashboard/index.tsx`
- Create: `frontend-react/src/views/system/profile/index.tsx`
- Create: `frontend-react/src/views/error/403.tsx`
- Create: `frontend-react/src/views/error/404.tsx`
- Create: `frontend-react/src/views/error/500.tsx`
- Test: `frontend-react/tests/unit/router.test.tsx`

**Interfaces:**
- Consumes: Task 2 stores/request/feedback/navigation, Task 3 `MenuIcon`, `AuthGuard`, `FileSpaceDialog`, `CommandPalette`, `@/api` (`getAdminApiSystemTenantSimpleList`, `getAdminApiSystemAuthCaptcha`, `postAdminApiSystemAuthLogin`, `getAdminApiInfraMonitorOverview`, `getAdminApiSystemUserProfile`, `putAdminApiSystemUserProfile`, `putAdminApiSystemUserProfilePassword`, `unwrapApi`)
- Produces:
  - `src/router/index.tsx`: `AppRoutes` mounting `/login`, `/403`, `/500`, and `<RequireAuth>` wrapping `<MainLayout>` with `/dashboard`, `/user/profile`, and dynamic leaf routes from `import.meta.glob('../views/**/*.tsx')` (plus trailing `* -> <NotFound404 />` rendered only after `permissionStore.loaded === true`)
  - Full runnable Ant Design Pro v6 shell + login + dashboard + profile + error pages

- [ ] **Step 1: Write failing router guard unit tests in `frontend-react/tests/unit/router.test.tsx`**

Pin Review Focus #3 using `MemoryRouter`:
1. Unauthenticated visit to `/infra/monitor?tab=1` redirects to `/login?redirect=%2Finfra%2Fmonitor%3Ftab%3D1`.
2. Authenticated visit while `permissionStore.loaded === false` invokes `fetchPermissionInfo()` once and shows loading spinner (never renders `页面不存在` / 404).
3. Authenticated visit to a menu route whose `permission` is missing redirects to `/403` (`无权访问当前页面`).

- [ ] **Step 2: Implement layout sub-components (`NotifyBell.tsx`, `SettingsDrawer.tsx`, `TagsView.tsx`) and `layout/index.tsx`**

Key details:
- `NotifyBell.tsx`: `Popover` (`width: 340`, fetches on open) + `Badge` + bell `Button` (`aria-label="站内通知"`). Shows green/gray SSE indicator (`实时推送已连接`/`实时推送未连接`), `全部已读`, clickable message list with `未读` red tag & `formatDateTime`. Mounts `fetchMessages()` + `connectSse()`, unmounts `disconnectSse()`.
- `SettingsDrawer.tsx`: Antd `Drawer` (`title="界面设置"`, `width={320}`): 深色模式 `Switch`, 导航布局 `Segmented` (`mix` 混合 / `side` 侧边 / `top` 顶部), 主题主色 6 swatches (`THEME_COLORS`), 组件尺寸 `Segmented` (`small` 紧凑 / `middle` 默认 / `large` 宽松), 显示多标签栏 `Switch`.
- `TagsView.tsx`: scrollable tab bar with close buttons (`aria-label="关闭标签"`, hidden for `affix`) and right `Dropdown` (`aria-label="标签操作"`: `刷新当前页`, `关闭其他标签`, `关闭全部标签`).
- `layout/index.tsx`: `@ant-design/pro-components` `<ProLayout>` (`title="RuoYi-Fastify-Pro"`, `layout={layout}`, `navTheme={dark ? 'realDark' : 'light'}`, `fixedHeader`, `fixSiderbar`, `collapsed`, `onCollapse`, dynamic `route.routes` built from `[首页大盘 (/dashboard), ...permissionStore.menus]`, `menuItemRender` navigating via React Router, `actionsRender` with `全局菜单搜索` + `Ctrl+K`, `切换暗色模式`, `全屏切换`, `<NotifyBell />`, `界面设置`, and `avatarProps` dropdown for `个人中心` & `退出登录`). Renders `<TagsView />` when `showTagsView`, `<main>` wrapping `<Outlet />` keyed by `${location.pathname}${location.search}-${refreshVersion}`, plus `<SettingsDrawer />` and `<CommandPalette />`.

- [ ] **Step 3: Implement `router/index.tsx`, `App.tsx`, and `main.tsx`**

Key details:
- `App.tsx`: `ConfigProvider` (`locale={zhCN}`, `componentSize={size}`, `theme={{ cssVar: { key: 'ruoyi-react' }, algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm, token: { colorPrimary: primaryColor, borderRadius: 6 } }}`) -> `<AntdApp>` -> `<FeedbackBridge />` + `<NavigatorBridge />` -> `<AppRoutes />`. Also configure `dayjs.locale('zh-cn')`.
- `router/index.tsx`:
  - `viewModules = import.meta.glob<{ default: React.ComponentType }>('../views/**/*.tsx')` cached into `React.lazy` map by normalized component path (`system/user/index`).
  - `RequireAuth`: checks `accessToken`; if absent, `<Navigate to="/login?redirect=..." replace />`; if `!permissionStore.loaded`, calls `fetchPermissionInfo()` in effect and renders centered full-screen `<Spin size="large" />`; on error clears all 4 stores and redirects to `/login?redirect=...`.
  - `RequirePermission`: if `permission` is non-empty and `!hasPermission(permission)`, renders `<Navigate to="/403" replace />`.
  - Progress bar `#route-progress-bar` + `document.title` + `tagsViewStore.addView(...)` synced on location change.

- [ ] **Step 4: Implement `login/index.tsx`, `dashboard/index.tsx`, `system/profile/index.tsx`, and `error/{403,404,500}.tsx`**

Key details:
- `login/index.tsx`: Ant Design Pro–style centered login card with gradient canvas, Tenant `Select` (`${name} (#${id})`, default `tenantId || '1'`), `用户名` (`placeholder="请输入用户名"`, validation `请输入用户名`), `密码` (`placeholder="请输入密码"`, validation `请输入密码`), conditional math SVG Captcha (`dangerouslySetInnerHTML`, click to reload, auto-reloads on error), `记住用户名` checkbox, dev-only `填入演示账号` (`1` / `admin` / `admin123`), `登 录` submit button -> `setTenantId`, `setTokens`, `fetchPermissionInfo`, toast `登录成功`, navigate to `redirect` (when starting with `/`) or `/dashboard`.
- `dashboard/index.tsx`: Ant Design Pro Welcome-inspired hero card (`欢迎回来，{displayName}` + tenant/role badges + quick refresh) + 6 KPI `Statistic` cards (`用户总数`, `在线会话`, `角色数量`, `租户数量`, `文件空间`, `定时任务`) + `近 7 天审计与登录趋势` responsive grouped bar chart with Antd `Tooltip` (`操作次数` / `登录次数`) + `快捷入口` grid (filtered by `hasPermission`) + `最近操作记录` Antd `Table` (with `刷新` button).
- `system/profile/index.tsx`: Left avatar/info card (`上传头像` via `uploadMultipart('/system/user/profile/avatar', file)` + `从文件空间更换头像` gated by `infra:file:query` opening `<FileSpaceDialog defaultFolder="avatar" />`) + Right `Tabs` (`基本资料` / `修改密码` min 6 chars & confirm match).
- `error/{403,404,500}.tsx`: Antd `<Result>` with Chinese titles (`无权访问当前页面` / `页面不存在` / `服务暂时不可用`) and `返回首页` button -> `/dashboard`.

- [ ] **Step 5: Verify typecheck, unit tests, and production build**

Run: `pnpm --dir frontend-react test && pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: Unit tests (`runtime.test.ts`, `components.test.ts`, `router.test.tsx`) PASS, `tsc` exits `0`, `vite build` outputs `frontend-react/dist/`.

- [ ] **Step 6: Commit Task 4**

```bash
git add frontend-react/src/layout frontend-react/src/router/index.tsx frontend-react/src/App.tsx frontend-react/src/main.tsx frontend-react/src/views/login frontend-react/src/views/dashboard frontend-react/src/views/system/profile frontend-react/src/views/error frontend-react/tests/unit/router.test.tsx
git commit -m "✨ feat(frontend-react)：完成 ProLayout 框架、动态路由与登录/欢迎大盘/个人中心页面"
```

---

### Task 5: System Core Views — User, Role & Menu Management

**Files:**
- Create: `frontend-react/src/views/system/user/index.tsx`
- Create: `frontend-react/src/views/system/role/index.tsx`
- Create: `frontend-react/src/views/system/menu/index.tsx`

**Interfaces:**
- Consumes: `@/api` (User, Role, Menu, Dept, Post Orval clients + `unwrapApi`), `@/utils/request` (`downloadBlob`, `uploadMultipart`), `AuthGuard`, `DictTag`, `DictSelect`, `MenuIcon`, `IconPicker`, `usePermissionStore`, `getFeedback`
- Produces: Leaf views matching `SEED_MENUS` components `system/user/index`, `system/role/index`, `system/menu/index`

- [ ] **Step 1: Implement `frontend-react/src/views/system/user/index.tsx`**

Requirements from spec:
- Split layout (`Row`/`Col`): Left `组织部门` card with `筛选部门` input, `全部` reset button when `deptId` selected, expanded Antd `Tree` from `getAdminApiSystemDeptSimpleList`.
- Right `<ProTable>` with built-in search (`用户名`, `手机号`, `状态` via `DictSelect`), toolbar buttons (`新增用户` `system:user:create`, `导出 Excel` `system:user:export` -> `downloadBlob('/system/user/export', ..., 'users.xlsx')`, `导入 Excel` `system:user:import`), built-in refresh/density/column visibility settings (`options={{ setting: true, reload: true, density: true }}`).
- Columns: `id`, `username`, `nickname`, `deptName`, `mobile`, inline status `Switch` (disabled if `row.id === 1` or `!hasPermission('system:user:update')`), `createTime`, row actions `编辑` (fetches `getAdminApiSystemUserGet`), `改密` (password modal min 6 chars), `删除` `Popconfirm` (disabled if `row.id === 1`).
- Create/Edit `Modal` (`新增用户` / `编辑用户`, OK button text `保存`, toasts `用户已创建` / `用户已更新`): `用户名` (disabled on edit, min 2), `昵称` (required), `初始密码` (create only, min 6), `归属部门` (`TreeSelect`, required), `手机号`, `邮箱`, `角色` (multi `Select`), `岗位` (multi `Select`), `状态` (`Radio.Group` 0/1).
- Import `Modal` (`批量导入用户`): `下载模板` (`downloadBlob('/system/user/import-template', undefined, 'user-import-template.xlsx')`), `Upload.Dragger` `.xlsx` calling `uploadMultipart('/system/user/import', file)`, displaying `{ created, skipped, errors }` toast & refreshing table.

- [ ] **Step 2: Implement `frontend-react/src/views/system/role/index.tsx`**

Requirements from spec:
- `<ProTable>` with `角色名称`, `角色编码`, `状态` filters; `新增角色` (`system:role:create`); columns `id`, `name`, `code`, `dataScope` (`DictTag: sys_data_scope`), `sort`, `status` (`DictTag: sys_common_status`), `remark`; row actions `编辑`, `菜单权限`, `数据权限`, `删除` `Popconfirm` (disabled when `code === 'super_admin'`).
- CRUD Modal (`code` disabled when `super_admin`).
- Assign Menu Modal (`分配菜单权限`): `父子独立勾选` checkbox (`checkStrictly`, default `true`), Antd `Tree` (`checkable`) from `getAdminApiSystemMenuSimpleList`, pre-loaded via `getAdminApiSystemRoleGet`, submits checked + halfChecked keys to `putAdminApiSystemRoleAssignMenu`.
- Data Scope Modal (`配置数据权限`, Cancel button `取消`): disabled role name, `DictSelect(sys_data_scope, allowClear=false)`; when `dataScope === 2`, renders `checkStrictly` department `Tree` from `getAdminApiSystemDeptSimpleList`; submits via `putAdminApiSystemRoleAssignDataScope`.

- [ ] **Step 3: Implement `frontend-react/src/views/system/menu/index.tsx`**

Requirements from spec:
- Search filter `菜单名称` + `查询`/`重置`, toolbar `新增菜单` (`system:menu:create`), `全部折叠`/`全部展开` toggling `expandedRowKeys`, refresh.
- Antd tree `Table` (`rowKey="id"`, `pagination={false}`): `name` with `<MenuIcon name={row.icon} />`, `type` (`DictTag: sys_menu_type`), `path`, `component`, `permission`, `sort`, `status` (`DictTag: sys_common_status`), row actions `新增下级` (hidden when `type === 3`), `编辑`, `删除` `Popconfirm`.
- CRUD Modal: `parentId` (`TreeSelect` rooted at `顶级目录` id `0`), `type` (`Radio.Group` 1目录/2菜单/3按钮), `name` (required), `icon` (`<IconPicker />`, hidden for type 3), `path` (required for type 1 & 2, hidden for type 3), `component` (type 2 only), `permission` (type 2 & 3), `sort`, `status` (0/1), `visible` `Switch` (type 1 & 2), `keepAlive` `Switch` (type 2 only).

- [ ] **Step 4: Verify typecheck and build**

Run: `pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: Both commands exit `0`.

- [ ] **Step 5: Commit Task 5**

```bash
git add frontend-react/src/views/system/user frontend-react/src/views/system/role frontend-react/src/views/system/menu
git commit -m "✨ feat(frontend-react)：实现用户管理、角色管理与菜单管理页面"
```

---

### Task 6: System Organization & Dict Views — Dept, Post & Dict Management

**Files:**
- Create: `frontend-react/src/views/system/dept/index.tsx`
- Create: `frontend-react/src/views/system/post/index.tsx`
- Create: `frontend-react/src/views/system/dict/index.tsx`

**Interfaces:**
- Consumes: `@/api` (Dept, Post, Dict Orval clients + `unwrapApi`), `useDictStore` (`invalidate`), `AuthGuard`, `DictTag`, `DictSelect`, `getFeedback`
- Produces: Leaf views matching `SEED_MENUS` components `system/dept/index`, `system/post/index`, `system/dict/index`

- [ ] **Step 1: Implement `frontend-react/src/views/system/dept/index.tsx`**

Tree `Table` (`pagination={false}`), `部门名称` filter, `新增部门`, `全部折叠`/`全部展开`, refresh; row actions `新增下级`, `编辑`, `删除` `Popconfirm` (disabled when `parentId === 0`); CRUD Modal with `parentId` `TreeSelect` rooted at `顶级部门 (id: 0)`, `name` (req), `leader`, `phone`, `email`, `sort`, `status`.

- [ ] **Step 2: Implement `frontend-react/src/views/system/post/index.tsx`**

`<ProTable>` with `岗位名称`, `岗位编码`, `状态` filters; `新增岗位`; columns `id`, `code`, `name`, `sort`, `status` (`DictTag`), `remark`; row actions `编辑`, `删除`; CRUD Modal (`code`, `name`, `sort`, `status`, `remark`).

- [ ] **Step 3: Implement `frontend-react/src/views/system/dict/index.tsx`**

`<ProTable>` for dict types (`字典名称`, `字典类型` filters; `新增字典类型`, `刷新字典缓存` calling `postAdminApiSystemDictRefreshCache()` + `dictStore.invalidate()`); clickable `type` link and `字典数据` button opening 680px `Drawer` (`字典项管理 · <name> (<type>)`) listing up to 100 items with `新增字典项`, `刷新`, `colorType` preview tag, `编辑`, `删除`; all type/item mutations call `dictStore.invalidate(...)`.

- [ ] **Step 4: Verify typecheck and build**

Run: `pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: Both commands exit `0`.

- [ ] **Step 5: Commit Task 6**

```bash
git add frontend-react/src/views/system/dept frontend-react/src/views/system/post frontend-react/src/views/system/dict
git commit -m "✨ feat(frontend-react)：实现部门管理、岗位管理与字典管理页面"
```

---

### Task 7: System SaaS & Operations Views — Tenant/Package, Notice & Online Users

**Files:**
- Create: `frontend-react/src/views/system/tenant/index.tsx`
- Create: `frontend-react/src/views/system/notice/index.tsx`
- Create: `frontend-react/src/views/system/online/index.tsx`

**Interfaces:**
- Consumes: `@/api` (Tenant, TenantPackage, Menu, Notice, Online Orval clients + `unwrapApi`), `AuthGuard`, `DictTag`, `DictSelect`, `formatDateTime`, `getFeedback`
- Produces: Leaf views matching `SEED_MENUS` components `system/tenant/index`, `system/notice/index`, `system/online/index`

- [ ] **Step 1: Implement `frontend-react/src/views/system/tenant/index.tsx`**

2 `Tabs`:
- `租户列表`: `ProTable` filtering by `name`, toolbar `新增租户`, columns `id`, `name`, resolved package name, `contactName`, `accountCount`, `expireTime` (`YYYY-MM-DD`), `status` (`DictTag`), actions `编辑`, `删除` (`id === 1` disabled). Modal: `name`, `packageId` select (default `1`), `contactName`, `contactMobile`, `accountCount` (1–99999, default `100`), `expireTime` `DatePicker` (default `2099-12-31`, serialized ISO), `domain`, create-only optional `adminUsername` & `adminPassword`, `status`.
- `租户套餐`: `ProTable` with `新增套餐`, columns `id`, `name`, `${menuIds.length} 项`, `status`, `remark`, actions `编辑`, `删除` (`id === 1` disabled). Modal: `name`, `checkStrictly` menu checkbox `Tree` from `getAdminApiSystemMenuSimpleList`, `status`, `remark`; refreshes `packageOptions` on mutation.

- [ ] **Step 2: Implement `frontend-react/src/views/system/notice/index.tsx`**

`<ProTable>` with `title` & `type` (`DictSelect: sys_notice_type`) filters; `新增公告`; row actions `推送站内信` (`system:notice:update` -> `postAdminApiSystemNoticePush({ id })` toasting `已向 N 位租户成员推送站内通知`), `编辑`, `删除`; CRUD Modal (`title`, `type`, `content` 5-row textarea, `status`).

- [ ] **Step 3: Implement `frontend-react/src/views/system/online/index.tsx`**

`<ProTable>` with `按用户名筛选` input, toolbar displaying `当前活跃会话数：${total}` + refresh, columns `jti`, `username`, `nickname`, `tenantId`, `ip`, `userAgent`, `loginTime`, row action `强退` `Popconfirm` (`system:online:delete` -> `deleteAdminApiSystemOnlineForceLogout({ jti })`).

- [ ] **Step 4: Verify typecheck and build**

Run: `pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: Both commands exit `0`.

- [ ] **Step 5: Commit Task 7**

```bash
git add frontend-react/src/views/system/tenant frontend-react/src/views/system/notice frontend-react/src/views/system/online
git commit -m "✨ feat(frontend-react)：实现租户与套餐、通知公告与在线用户页面"
```

---

### Task 8: Infra Governance Views — Config, Audit Logs & File Space

**Files:**
- Create: `frontend-react/src/views/infra/config/payload.ts`
- Create: `frontend-react/src/views/infra/config/index.tsx`
- Create: `frontend-react/src/views/infra/log/index.tsx`
- Create: `frontend-react/src/views/infra/file/index.tsx`
- Test: `frontend-react/tests/unit/config-payload.test.ts`

**Interfaces:**
- Consumes: `@/api` (Config, Log, File Orval clients + `unwrapApi`), `@/utils/request` (`downloadBlob`, `uploadMultipart`), `AuthGuard`, `formatDateTime`, `formatFileSize`, `getFeedback`
- Produces:
  - `buildConfigUpdatePayload(form, wasHidden)`: pure helper omitting `value` when editing a hidden config with blank input
  - Leaf views matching `SEED_MENUS` components `infra/config/index`, `infra/log/index`, `infra/file/index`

- [ ] **Step 1: Write failing unit test in `frontend-react/tests/unit/config-payload.test.ts`**

Pin Review Focus #4:
1. When `wasHidden === true`, `form.visible === false`, and `form.value.trim() === ''`, `buildConfigUpdatePayload` omits the `value` property entirely.
2. When `wasHidden === true` and `form.value === 'new-secret'`, `buildConfigUpdatePayload` includes `value: 'new-secret'`.
3. When `wasHidden === false`, `buildConfigUpdatePayload` always includes `value`.

- [ ] **Step 2: Run unit test to verify it fails**

Run: `pnpm --dir frontend-react test`
Expected: FAIL because `payload.ts` does not exist.

- [ ] **Step 3: Implement `config/payload.ts`, `config/index.tsx`, `log/index.tsx`, and `file/index.tsx`**

Key details:
- `config/index.tsx`: `<ProTable>` (`name`, `key`, `category` filters; `新增参数`; `visible` Tag `可见`/`隐藏`); Edit Modal clears `value` with placeholder `留空则保留原隐藏值` when editing `!row.visible` and builds submit body with `buildConfigUpdatePayload`.
- `log/index.tsx`: 2 `Tabs`: `操作日志` (`module`/`username`/`method` filters, `导出 Excel` -> `operate-logs.xlsx`, `查看` opening 520px `Drawer` `操作日志详情` with formatted redacted JSON in dark `<pre>`) and `登录日志` (`username` filter, `导出 Excel` -> `login-logs.xlsx`).
- `file/index.tsx`: folder `Radio.Group` (`全部` + API folders), filename search (`搜索文件名`), `查询`, Grid/Table `Segmented` (`网格`/`列表`), `上传文件` (`infra:file:create` using hidden `<input type="file">` or Antd `<Upload showUploadList={false} customRequest={...}>` uploading to `folder === 'all' ? 'default' : folder`, toasting `上传成功`), Grid cards (`div.border` with `Image.PreviewGroup` lightbox or file icon, filename, size · storage, `复制链接`, `删除` `Popconfirm` toasting `删除成功`), Table view, Antd `Pagination` (`pageSize: 12`, `pageSizeOptions: [12, 24, 48]`).

- [ ] **Step 4: Run unit tests, typecheck, and build**

Run: `pnpm --dir frontend-react test && pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: All unit tests PASS, typecheck and build exit `0`.

- [ ] **Step 5: Commit Task 8**

```bash
git add frontend-react/src/views/infra/config frontend-react/src/views/infra/log frontend-react/src/views/infra/file frontend-react/tests/unit/config-payload.test.ts
git commit -m "✨ feat(frontend-react)：实现参数配置、审计日志与文件空间页面"
```

---

### Task 9: Infra Runtime Views — Scheduled Jobs, Code Generator & System Monitor

**Files:**
- Create: `frontend-react/src/views/infra/job/index.tsx`
- Create: `frontend-react/src/views/infra/codegen/index.tsx`
- Create: `frontend-react/src/views/infra/monitor/index.tsx`

**Interfaces:**
- Consumes: `@/api` (Job, Codegen, Monitor Orval clients + `unwrapApi`), `AuthGuard`, `DictSelect`, `formatDateTime`, `formatUptime`, `getFeedback`
- Produces: Leaf views matching `SEED_MENUS` components `infra/job/index`, `infra/codegen/index`, `infra/monitor/index` (completing all 15 `SEED_MENUS` views)

- [ ] **Step 1: Implement `frontend-react/src/views/infra/job/index.tsx`**

`<ProTable>` (`name`, `status` via `DictSelect: infra_job_status`), `新增任务`, inline `运行状态` `Switch` (`putAdminApiInfraJobUpdateStatus`), row actions `执行一次` (`infra:job:trigger` toasting duration + result), `执行日志` (680px `Drawer` `执行日志 · <job.name>`, 30 rows), `编辑`, `删除`; CRUD Modal loading `getAdminApiInfraJobHandlers()` (`${label} (${name})`, default `demoHeartbeat`, cron default `0 */30 * * * *`, status default `1`).

- [ ] **Step 2: Implement `frontend-react/src/views/infra/codegen/index.tsx`**

Split `Row`/`Col`: Left `PostgreSQL 数据表` card (`刷新` button, `筛选表名` input, clickable table list with `${columnCount} 列`, auto-selects first table); Right preview card calling `getAdminApiInfraCodegenPreview`, displaying `共 N 个字段，生成 M 个标准模板文件`, `复制当前文件代码` button, file `Tabs` by basename, full path header + dark `<pre><code>` block.

- [ ] **Step 3: Implement `frontend-react/src/views/infra/monitor/index.tsx`**

Top bar: health `Tag` (`全链路健康` / `检查中...` / `服务异常`), latency text (`PostgreSQL Xms · Redis Yms`), `每 10s 刷新` `Switch` (`useEffect` `setInterval(10_000)` cleaned up on unmount or toggle off), `立即刷新` button; 2-col cards `Node.js 运行时与主机信息` & `Redis 缓存与会话状态` (with computed `命中率` `%` or `暂无统计`) using Antd `Descriptions`; 2 info cards (`OpenAPI / Swagger 契约文档` conditional on `health.docsEnabled`, `Prometheus & Grafana 监控栈`).

- [ ] **Step 4: Verify typecheck and build**

Run: `pnpm --dir frontend-react typecheck && pnpm --dir frontend-react build`
Expected: Both commands exit `0`.

- [ ] **Step 5: Commit Task 9**

```bash
git add frontend-react/src/views/infra/job frontend-react/src/views/infra/codegen frontend-react/src/views/infra/monitor
git commit -m "✨ feat(frontend-react)：实现定时任务、代码生成与系统监控页面"
```

---

### Task 10: Backend Codegen React Template, Repo Tooling, ESLint, Check-Repo, Deployment & Docs

**Files:**
- Modify: `backend/src/modules/infra/codegen/routes.ts` (add 5th generated template `frontend-react/src/views/biz/${routePrefix}/index.tsx`)
- Modify: `backend/tests/infra-p3.test.ts:171` (expect `5` generated files)
- Modify: `backend/tests/security-hardening.test.ts:596-615` (assert generated React file uses `ProTable`, `unwrapApi`, and zero raw `axios`/`@/utils/request`)
- Modify: `package.json` (extend `typecheck` & `build`, add `dev:vue`, `dev:react`, `build:vue`, `build:react`, `test:e2e:react`, `test:react`, add `eslint-plugin-react-hooks` devDep)
- Modify: `eslint.config.mjs` (ignore `frontend-react/src/api/generated/**`, lint `frontend-react/src/**/*.{ts,tsx}` & `frontend-react/tests/**/*.ts` with React Hooks + API/SSE security rules)
- Modify: `scripts/check-repo.mjs` (verify `SEED_MENUS` in both `frontend/` and `frontend-react/`; extend `checkDocsAndSkills` for `frontend-react`)
- Modify: `.gitignore` (add `frontend-react/tests/e2e/.auth/` & `!frontend-react/.env.development`)
- Create: `frontend-react/Dockerfile`, `frontend-react/nginx.conf`, `frontend-react/AGENTS.md`
- Modify: `docker-compose.prod.yml` (`context: ./${FRONTEND_DIR:-frontend}` + `frontend-react` under `profiles: ['dual']` on `${FRONTEND_REACT_PORT:-8080}:80`)
- Modify: `deploy.sh` (`FRONTEND=vue|react|both`, default `vue`)
- Modify: `.github/workflows/ci.yml` (add `frontend-react` build/typecheck/unit job and React E2E verification)
- Modify: `AGENTS.md`, `README.md`, `docs/architecture.md`, `.agents/skills/verify-change/SKILL.md`, `.agents/skills/add-crud-module/SKILL.md`

**Interfaces:**
- Consumes: All 15 `SEED_MENUS` views created in Tasks 5–9
- Produces: Full dual-frontend repo validation, codegen, CI, and `FRONTEND=vue|react|both` deployment support

- [ ] **Step 1: Update backend `infra/codegen` tests first (TDD) and add React template**

Update `backend/tests/infra-p3.test.ts` (`expect(preview.json().data.files.length).toBe(5)`) and `backend/tests/security-hardening.test.ts` (find `index.tsx`, assert `ProTable`, `unwrapApi`, `getAdminApiBizSysPostPage`, and `not.toContain('@/utils/request')` / `not.toContain('axios')`).
Run: `pnpm --dir backend test -- tests/infra-p3.test.ts tests/security-hardening.test.ts` (confirm fails before implementation).
Add `reactCode` template in `backend/src/modules/infra/codegen/routes.ts` returning `{ filename: \`frontend-react/src/views/biz/${routePrefix}/index.tsx\`, language: 'typescript', content: reactCode }`.
Re-run backend tests to confirm PASS.

- [ ] **Step 2: Wire root `package.json`, `eslint.config.mjs`, `scripts/check-repo.mjs`, and `.gitignore`**

Install `eslint-plugin-react-hooks` at root (`pnpm install`), configure ESLint for `frontend-react/` mirroring Vue's exact `no-restricted-imports` and `no-restricted-syntax` rules, and extend `scripts/check-repo.mjs` so every `SEED_MENUS` leaf checks both `.vue` and `.tsx` views and doc link validation covers `frontend-react/`.

- [ ] **Step 3: Create `frontend-react/Dockerfile`, `frontend-react/nginx.conf`, `frontend-react/AGENTS.md` and update `docker-compose.prod.yml`, `deploy.sh`, `ci.yml`, and docs**

Ensure `deploy.sh` handles:
- `FRONTEND=vue` (default): builds & starts `backend` + `frontend` (`FRONTEND_DIR=frontend`) on `:80`.
- `FRONTEND=react`: builds & starts `backend` + `frontend` (`FRONTEND_DIR=frontend-react`) on `:80`.
- `FRONTEND=both`: runs with `--profile dual`, building & starting `backend`, `frontend` (`:80`), and `frontend-react` (`:${FRONTEND_REACT_PORT:-8080}`).

- [ ] **Step 4: Run repo gates and Compose config validation**

Run:
- `pnpm verify` (executes `check:repo`, `typecheck`, `lint`, `test:backend`, `build`)
- `pnpm --dir frontend-react test`
- `docker compose -f docker-compose.prod.yml config --quiet` (with dummy required env vars for default, `FRONTEND_DIR=frontend-react`, and `--profile dual`)
Expected: Every check exits `0` with zero warnings/errors.

- [ ] **Step 5: Commit Task 10**

```bash
git add backend/src/modules/infra/codegen/routes.ts backend/tests/infra-p3.test.ts backend/tests/security-hardening.test.ts package.json pnpm-lock.yaml eslint.config.mjs scripts/check-repo.mjs .gitignore frontend-react/Dockerfile frontend-react/nginx.conf frontend-react/AGENTS.md docker-compose.prod.yml deploy.sh .github/workflows/ci.yml AGENTS.md README.md docs/architecture.md .agents/skills/verify-change/SKILL.md .agents/skills/add-crud-module/SKILL.md
git commit -m "🔧 chore(frontend-react)：接入双前端工程门禁、代码生成、CI 与多框架部署切换"
```

---

### Task 11: Playwright E2E Suite Parity & Full Dual-Frontend Regression Verification

**Files:**
- Create: `frontend-react/playwright.config.ts`
- Create: `frontend-react/tests/e2e/global.setup.ts`
- Create: `frontend-react/tests/e2e/login.spec.ts`
- Create: `frontend-react/tests/e2e/user-crud.spec.ts`
- Create: `frontend-react/tests/e2e/modules-smoke.spec.ts`
- Create: `frontend-react/tests/e2e/full-ux.spec.ts`

**Interfaces:**
- Consumes: Live Fastify backend on `127.0.0.1:3000` (with seeded PG `5433` & Redis `6379`) + Vite React dev server on `127.0.0.1:5180` (`--strictPort`)
- Produces: Full Playwright E2E parity proof for React frontend + confirmed non-regression of Vue frontend

- [ ] **Step 1: Create `frontend-react/playwright.config.ts` and all 5 E2E files**

Mirror Vue's exact test scenarios using semantic locators & Antd v6 modal/popconfirm selectors (`.ant-modal`, `.ant-popconfirm`):
1. `global.setup.ts`: login `admin`/`admin123` -> `/dashboard` (`用户总数`) -> save `tests/e2e/.auth/admin.json`.
2. `login.spec.ts`: unauthenticated `/infra/monitor` -> `/login?redirect=...`, empty submit -> `请输入用户名`, login -> restores `/infra/monitor` (`全链路健康`).
3. `user-crud.spec.ts`: `/system/user` (`组织部门`) -> create unique user -> filter & edit nickname -> delete via Popconfirm -> confirm clean removal.
4. `modules-smoke.spec.ts`: dark mode `html.dark` toggle, Role Data Scope modal, Dict Data drawer, Job `执行一次` (`/Heartbeat OK/`), Codegen live table inspection (`/共 \d+ 个字段/`), Monitor (`全链路健康`, `Node.js 运行时与主机信息`, `Redis 缓存与会话状态`), Online sessions (`/当前活跃会话数/`).
5. `full-ux.spec.ts`: `Ctrl+K` Command Palette -> `岗位管理` (`总经理`), `Ctrl+K` -> `部门管理` (`研发中心`), TagsView close button count `2 -> 1`, File Space upload + verify + delete, Profile (`基本资料` / `修改密码`), remaining 5 admin/infra routes smoke check, plus strict assertions `pageErrors === []`, `consoleErrors === []`, `failedResponses === []`.

- [ ] **Step 2: Run full verification against live backend**

Ensure PG `5433`, Redis `6379`, migrated/seeded DB, and backend `127.0.0.1:3000` are running, then execute:
- `pnpm test:e2e:react`
- `pnpm test:e2e` (Vue non-regression check)
- `pnpm verify` (final `check:repo`, `typecheck`, `lint`, `test:backend`, `build`)
Expected: Both React and Vue Playwright E2E suites PASS 100%, and `pnpm verify` PASSES 100%.

- [ ] **Step 3: Commit Task 11**

```bash
git add frontend-react/playwright.config.ts frontend-react/tests/e2e
git commit -m "✅ test(frontend-react)：补充 React 版全链路 Playwright E2E 回归测试"
```
