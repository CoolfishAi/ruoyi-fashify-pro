# React + Ant Design v6 前端（`frontend-react/`）设计文档

- **日期**: 2026-12-31
- **状态**: 待审阅与确认
- **参考设计**: [Ant Design Pro Welcome](https://preview.pro.ant.design/welcome)

---

## 1. 背景与目标（Intent & Why）

`ruoyi-fastify-pro` 当前仅提供 Vue 3 + Element Plus 前端（`frontend/`）。本次新增一套基于 **React 19 + Ant Design v6 + ProComponents v3** 的管理后台前端（`frontend-react/`），参考 Ant Design Pro 的视觉规范与交互体验，与现有 Vue 3 前端共享同一套 Fastify 后端与 OpenAPI 契约。

核心诉求：
- **功能 100% 对齐 Vue 版**：两套前端均完整可用，覆盖全部 15 个数据库种子菜单模块、登录、首页大盘、个人中心、错误页及全部 Shell/安全/实时能力。
- **按场景独立部署**：两套前端互不耦合，开发可并行启动，生产可按需仅部署 Vue、仅部署 React（默认 80 端口），或双前端同时部署。

---

## 2. 范围界定（Goals / Non-Goals / Anti-Goals）

### Goals（必须达成）
1. **零破坏现有体系**：`backend/`（仅允许向后兼容的增量调整）与 Vue `frontend/` 的既有构建、测试、E2E 与默认部署行为保持不变。
2. **功能与权限完全一致**：动态菜单路由、RBAC 按钮与页面权限、多租户登录与图形验证码、JWT 单飞刷新与登出竞态防护、SSE 一次性 ticket 实时通知、字典缓存与失效、多标签栏 TagsView、Ctrl+K 命令面板、亮暗/主色/紧凑度/导航布局设置、Excel 导入导出、文件空间上传预览与选择器、定时任务触发与日志、代码生成预览、系统监控自动刷新。
3. **Ant Design Pro v6 体验**：基于 `antd@^6.7`、`@ant-design/icons@^6.3`、`@ant-design/pro-components@^3.0`，采用 `ProLayout`（默认 `mix` 混合导航，支持 `side`/`top` 切换）、`PageContainer`、`ProTable`、`ModalForm`/`DrawerForm`、`ConfigProvider` CSS 变量模式（`cssVar`）和 `<App>` 上下文反馈体系，首页融合 Ant Design Pro Welcome 视觉与实时大盘指标。
4. **完整工程门禁与独立部署**：纳入 `pnpm check:repo`、`pnpm typecheck`、`pnpm lint`、`pnpm build`、CI、Playwright E2E，并提供 `frontend-react/Dockerfile`、`nginx.conf` 以及 `docker-compose.prod.yml` / `deploy.sh` 的按框架部署切换能力。

### Non-Goals（明确不做）
- 不将仓库改造为 pnpm Workspace Monorepo，不抽离跨前端共享 npm 包。
- 不使用 Umi Max 4（`@umijs/max`）脚手架或 Umi 编译期路由体系。
- 不修改 PostgreSQL 数据库表结构或破坏现有 REST API 契约。
- 不引入重型图表库（如 ECharts / `@ant-design/plots`），首页 7 天趋势图使用基于 Ant Design 设计令牌的轻量响应式 SVG/CSS 分组柱状图与 `Tooltip`（设计方决策）。

### Anti-Goals（绝对避免）
- 在 `ProLayout` 中硬编码业务菜单，而非从 `GET /admin-api/system/auth/get-permission-info` 动态渲染。
- 在 React 树外直接调用 Antd 静态 `message.error` / `notification.info`（Antd v6 静态方法无法响应动态暗色主题与 token，必须通过 `App.useApp()` 桥接）。
- 绕过 Orval 生成客户端手写 `axios` 请求，或使用 `?token=` 连接 SSE。
- 破坏 `sys_menu.component` 与 `sys_menu.icon` 在 Vue 与 React 两端之间的数据库双向兼容。

---

## 3. 约束条件（Constraints）

1. **仓库结构约定**：根 `AGENTS.md` 规定各子工程为独立 pnpm 包、独立 `pnpm-lock.yaml`、无 pnpm workspace；根 `package.json` 承载 ESLint 9 和薄封装脚本。
2. **共享数据库契约**：
   - `sys_menu.component` 存储如 `system/user/index` 的无后缀路径，必须同时解析到 `frontend/src/views/system/user/index.vue` 与 `frontend-react/src/views/system/user/index.tsx`。
   - `sys_menu.icon` 存储 Vue `IconPicker` 的 35 个图标名称（如 `Setting`、`Cpu`、`OfficeBuilding`、`FolderOpened`、`MagicStick`），React 端必须完整兼容并双向读写同一套图标键名，保证任意一端创建的菜单在另一端图标正常显示。
3. **API 与安全铁律**：
   - 所有 JSON 接口必须经 Orval 生成函数（`src/api/index.ts`）+ `unwrapApi()` 调用；仅 `uploadMultipart` / `downloadBlob` 允许从 `src/utils/request.ts` 导入。
   - 实时通知必须先调用 `POST /admin-api/system/notify/sse-ticket` 获取一次性 ticket，再以 `?ticket=` 建立 `EventSource`。
   - 不得出现 `/admin-api/..` 路径穿越。
4. **Antd v6 与 React 19 兼容性**：
   - 已核实 npm 稳定版：`react@19.x`、`antd@^6.7.5`、`@ant-design/icons@^6.3.4`、`@ant-design/pro-components@^3.0.0`（peerDependencies: `antd ^6.0.0`, `react >=18.0.0`）。
   - 禁止引入 v5 遗留补丁 `@ant-design/v5-patch-for-react-19`。

---

## 4. 方案比选（Approaches）

| 方案 | 核心思路 | 权衡 | 结论 |
| --- | --- | --- | --- |
| **方案 A（已选）** | 新增独立平级包 `frontend-react/`，采用 **Vite 6 + React 19 + React Router 7 + Zustand 5 + Antd v6 + ProComponents v3 + Orval + Playwright** | API 生成代码和请求拦截器在两个前端目录各维护一份（由各自 `pnpm gen:api` 同步）；但彻底解耦、独立 Nginx 镜像、构建与路由透明、对现有 Vue 与动态菜单零冲突 | **用户确认采用** |
| 方案 B | 独立 `frontend-react/`，基于官方 Ant Design Pro v6（Umi Max 4） | 与 `preview.pro.ant.design` 源码形态最接近，但引入与 Vite/Orval/ESLint 9 割裂的构建运行时，且 Umi 编译期路由与 `sys_menu` 运行时动态菜单衔接繁琐 | 放弃 |
| 方案 C | 升级为 pnpm Workspace Monorepo，抽离共享 `packages/api-client/` | 减少两端 API 客户端重复，但破坏独立包与单目录 Docker build context 约定，增大按框架独立部署复杂度 | 放弃 |

---

## 5. 核心技术栈与端口约定

以下技术栈细节为设计方基于方案 A 的推荐决策：

- **构建与语言**：Vite 6（`@vitejs/plugin-react` 锁定与 Vite 6 兼容的主版本，避免拉取面向 Vite 8 的 `6.x`）、TypeScript 5.7+、React 19、Tailwind CSS v3（仅用于细粒度间距/响应式辅助，关闭 Preflight 以避免干扰 Antd v6 基础样式；主样式全部由 Antd v6 `cssVar` Token 驱动）。
- **UI 组件库**：`antd@^6.7.5`、`@ant-design/icons@^6.3.4`、`@ant-design/pro-components@^3.0.0`、`dayjs`（中文 locale `zh-cn`）。
- **路由与状态**：`react-router-dom@^7`、`zustand@^5`。
- **HTTP 与 API 生成**：`axios@^1.7.9`、`orval@^8.57.0`（与 Vue 端同版本配置）。
- **测试**：`@playwright/test@^1.50.1`。
- **端口规划（双端可同时启动不冲突）**：
  - Vue 开发：`127.0.0.1:5173`；Vue E2E：`127.0.0.1:5179`（保持不变）
  - React 开发：`127.0.0.1:5174`；React E2E：`127.0.0.1:5180`
  - React Vite 代理：`/admin-api` 与 `/health` 代理至 `process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:3000'`。
  - 后端默认 `CORS_ORIGIN`（[backend/src/app.ts](file:///d:/CoolfishAi/ruoyi-fastify-pro/backend/src/app.ts) 与 [backend/.env.example](file:///d:/CoolfishAi/ruoyi-fastify-pro/backend/.env.example)）扩展为同时包含 `5174` 与 `5180`。

---

## 6. 架构与运行时设计

### 6.1 目录结构（`frontend-react/`）

```text
frontend-react/
├── AGENTS.md                   # React 前端约定与约束
├── Dockerfile                  # 两阶段 node:22-alpine -> nginx:1.27-alpine
├── nginx.conf                  # 复用 Vue 同款 /admin-api (SSE off-buffer)、/health、SPA fallback
├── index.html
├── package.json
├── pnpm-lock.yaml
├── orval.config.ts             # input: ORVAL_INPUT || http://127.0.0.1:3000/docs/json
├── playwright.config.ts        # 127.0.0.1:5180 --strictPort, setup/chromium/auth-flow
├── tsconfig.json
├── vite.config.ts              # 127.0.0.1:5174, manualChunks(react/antd/pro/icons)
├── src/
│   ├── main.tsx                # 挂载 ConfigProvider + Antd App + BrowserRouter
│   ├── App.tsx                 # 主题/尺寸/中文 Locale/FeedbackBridge/AppRoutes
│   ├── styles/index.css        # 路由进度条、深色滚动条、ProLayout 微调
│   ├── utils/
│   │   ├── feedback.ts         # App.useApp() 单例桥接 (message/notification/modal) + 1500ms 错误去重
│   │   ├── format.ts           # 时间/文件大小/运行时长格式化
│   │   └── request.ts          # Axios、401单飞刷新+登出竞态守卫、orvalMutator、downloadBlob、uploadMultipart
│   ├── api/
│   │   ├── generated/          # Orval 自动生成（不手改，ESLint ignore）
│   │   └── index.ts            # 统一重导出 19 个 tag 模块 + unwrapApi
│   ├── store/
│   │   ├── app.ts              # collapsed, dark, primaryColor, size, layout, showTagsView, settingsOpen, commandOpen
│   │   ├── auth.ts             # accessToken, refreshToken, expiresTime, tenantId, user, logout
│   │   ├── permission.ts       # roles, permissions, menus, loaded, fetchPermissionInfo(单飞防重), hasPermission, hasRole
│   │   ├── dict.ts             # dictMap, version, inflight去重, loadDict, invalidate
│   │   ├── notify.ts           # messages(上限30), unreadCount, connected, connectSse(?ticket= + 2s..30s退避), disconnectSse
│   │   └── tagsView.ts         # visitedViews(首页固定), refreshVersions, addView/delView/delOthers/delAll/triggerRefresh
│   ├── hooks/
│   │   └── useDict.ts          # 订阅 dictStore.version 自动重拉
│   ├── components/
│   │   ├── AuthGuard.tsx       # 替代 v-hasPermi / v-hasRole
│   │   ├── MenuIcon.tsx        # 35 个数据库图标键名 -> @ant-design/icons 映射表 + 兜底
│   │   ├── IconPicker.tsx      # 35 预设图标 Popover 选择器（搜索 + 5列网格）
│   │   ├── DictTag.tsx         # 字典彩色 Tag (primary/success/info/warning/danger -> Antd Tag color)
│   │   ├── DictSelect.tsx      # 支持 valueType: 'number' | 'string'
│   │   ├── FileSpaceDialog.tsx # 760px 文件选择弹窗（分组、搜索、上传、4列卡片、确认）
│   │   └── CommandPalette.tsx  # Ctrl+K / Cmd+K + Esc 全局菜单检索弹窗 (.command-palette-dialog)
│   ├── layout/
│   │   ├── index.tsx           # ProLayout (mix/side/top) + Header 操作区 + TagsView + Outlet + Drawers
│   │   ├── NotifyBell.tsx      # Badge + Popover + SSE 连接绿/灰点 + 全部已读 + 单条已读
│   │   ├── SettingsDrawer.tsx  # 深色模式、导航布局(mix/side/top)、主题主色、组件尺寸、显示多标签栏
│   │   └── TagsView.tsx        # 多标签栏 + 关闭按钮(aria-label="关闭标签") + 右侧标签操作下拉
│   ├── router/
│   │   ├── index.tsx           # 声明式动态路由 + import.meta.glob('../views/**/*.tsx') + React.lazy
│   │   └── navigation.ts       # 导航引用桥接（供 request.ts 401 时无刷新跳转 /login）
│   └── views/
│       ├── login/index.tsx
│       ├── dashboard/index.tsx
│       ├── error/{403,404,500}.tsx
│       ├── system/{user,role,menu,dept,post,dict,tenant,notice,online,profile}/index.tsx
│       └── infra/{config,log,file,job,codegen,monitor}/index.tsx
└── tests/
    └── e2e/
        ├── global.setup.ts
        ├── login.spec.ts
        ├── user-crud.spec.ts
        ├── modules-smoke.spec.ts
        └── full-ux.spec.ts
```

### 6.2 主题、视觉与 Ant Design Pro v6 规范
- **ConfigProvider 配置**：启用 `theme.cssVar`、`theme.algorithm`（亮色 `defaultAlgorithm` / 深色 `darkAlgorithm`）、`token.colorPrimary`（默认 `#1677ff` Ant Design 拂晓蓝；预设色板同时包含 Vue 端 5 色 `#2563eb`/`#059669`/`#4f46e5`/`#d97706`/`#e11d48` 与 `#1677ff`）、`locale={zhCN}`、`componentSize`（`'small' | 'middle' | 'large'`，兼容读取旧 `'default'` 映射为 `'middle'`）。
- **DOM 暗色同步**：`useAppStore` 初始化及 `dark` 变更时同步 `document.documentElement.classList.toggle('dark', dark)`，确保 Tailwind `dark:` 样式与 E2E 深色断言一致。
- **FeedbackBridge（非组件上下文反馈）**：在 `<AntdApp>` 内挂载零渲染组件，把 `App.useApp()` 的 `message`、`notification`、`modal` 注入 `src/utils/feedback.ts`，供 `request.ts` 错误提示（含 1500ms 同文案去重）与 `notify.ts` SSE 通知弹窗使用。
- **ProLayout 外壳**：
  - 默认 `layout="mix"`（与 `preview.pro.ant.design/welcome` 一致），用户可在 `SettingsDrawer` 切换 `mix` / `side` / `top`。
  - 顶栏右侧依次放置：`搜索菜单 (Ctrl+K)`（`aria-label="全局菜单搜索"`）、深色模式切换（`aria-label="切换暗色模式"`）、全屏切换（`aria-label="全屏切换"`）、`<NotifyBell />`（`aria-label="站内通知"`）、界面设置（`aria-label="界面设置"`）、用户头像下拉（`个人中心` / `退出登录`）。
  - 菜单源严格由 `[首页大盘 (/dashboard), ...permissionStore.menus]` 动态生成，过滤 `visible === false || type === 3`。
- **多标签页刷新机制（设计方决策）**：
  - React Router 不引入非官方第三方 keep-alive 插件（避免 React 19 + Antd Portal 残留或生命周期异常）。
  - `TagsView` 保留完整多标签切换、关闭单个/其他/全部、固定首页大盘能力；点击“刷新当前页”递增 `refreshVersions[fullPath]` 并作为 `<Outlet>` 外层容器 `key`，强制干净重挂载并重新拉取数据。
  - 系统监控页 10 秒轮询定时器在组件挂载时开启、卸载时 `clearInterval` 清理，无后台泄漏。

### 6.3 认证、请求拦截与动态路由
1. **HTTP 拦截器（`src/utils/request.ts`）**：完整对齐 Vue 端逻辑：
   - 请求头注入 `Authorization: Bearer <accessToken>` 与 `tenant-id`（默认 `'1'`）。
   - 响应信封 `code === 0` 放行，非 `0` 经 `showErrorToast` 去重提示并 reject。
   - `401` 单飞刷新（`isRefreshing` + `refreshWaiters`）：排除 `/system/auth/login` 与 `/system/auth/refresh-token`；请求发出后若发现 `localStorage['accessToken']` 已被并发刷新更新则直接复用新 token；若发现已被登出清空或刷新返回时 `refreshToken` 已变更则返回 `stale`，避免登出竞态覆盖会话或误弹窗。
   - 不可恢复 `401`（800ms 冷却防抖）：清除 token、提示“登录已过期，请重新登录”、重置 `auth`/`permission`/`tagsView`/`notify` 四个 store 并通过导航桥跳转 `/login?redirect=<fullPath>`。
   - `downloadBlob` 兼容检查 `application/json` 错误响应体，解析 `content-disposition` 文件名触发下载；`uploadMultipart` 以 `file` 字段提交 `FormData`。
2. **声明式动态路由（`src/router/index.tsx`）**：
   - `import.meta.glob('../views/**/*.tsx')` 配合 `React.lazy` 映射 `menu.component`。
   - 未登录访问受保护路径重定向 `/login?redirect=<encodedFullPath>`；已登录访问 `/login` 重定向 `/dashboard`。
   - 已登录且 `!permissionStore.loaded` 时触发单飞 `fetchPermissionInfo()`（防止 React 19 StrictMode 双次请求），加载中展示全屏 `<Spin>`；失败则清空 4 个 store 重定向 `/login`。
   - 权限加载完成后动态生成叶子菜单 `<Route>`（内嵌 `<RequirePermission permission={menu.permission}>`，无权跳 `/403`），并将 `* -> <NotFound404 />` 置于末尾，确保任意深链直达或页面刷新均不误跳 404。
   - 路由变更同步 `document.title = '<title> - RuoYi-Fastify-Pro'` 与 `tagsViewStore.addView(...)`，并驱动顶部轻量进度条 `#route-progress-bar`。

### 6.4 图标双向兼容映射表（`MenuIcon`）
数据库 `sys_menu.icon` 的 35 个预设键名全部映射到 `@ant-design/icons`（示例：`Odometer -> DashboardOutlined`、`Setting -> SettingOutlined`、`User -> UserOutlined`、`Avatar -> IdcardOutlined`、`Menu -> MenuOutlined`、`OfficeBuilding -> ApartmentOutlined`、`Postcard -> ContactsOutlined`、`Collection -> BookOutlined`、`Suitcase -> BankOutlined`、`Bell -> BellOutlined`、`Connection -> ApiOutlined`、`Cpu -> ClusterOutlined`、`Tools -> ToolOutlined`、`Document -> FileTextOutlined`、`FolderOpened -> FolderOpenOutlined`、`Timer -> ClockCircleOutlined`、`MagicStick -> CodeOutlined`、`Monitor -> DesktopOutlined` 等其余 17 个图标一一映射），未知名称安全回退 `AppstoreOutlined`。`IconPicker` 选中后写入的仍是这 35 个标准键名。

---

## 7. 19 个页面全功能对齐清单

| 分类 | 路由 / 组件路径 | 核心功能与权限（与 Vue 100% 对齐） |
| --- | --- | --- |
| 登录 | `/login` (`login/index`) | 租户下拉（含 `#id` 与 fallback）、用户名记忆、密码、条件 SVG 数学验证码（点击刷新 + 失败自动刷新）、`DEV` 填入演示账号、登录后拉取权限并跳 `redirect` 或 `/dashboard` |
| 首页大盘 | `/dashboard` (`dashboard/index`) | 融合 `preview.pro.ant.design/welcome` 欢迎头卡（当前用户问候 + 快捷刷新）+ 6 个实时统计指标卡（`用户总数`/`在线会话`/`角色数量`/`租户数量`/`文件空间`/`定时任务`）+ 近 7 天审计与登录趋势分组柱状图 + 权限过滤快捷入口 + 最近操作记录表 |
| 个人中心 | `/user/profile` (`system/profile/index`) | 左侧头像/角色信息卡 + 直接上传头像（`POST /system/user/profile/avatar`）+ 从文件空间选头像（`infra:file:query`）；右侧 `基本资料` / `修改密码` 双 Tab |
| 错误页 | `/403`, `/404`, `/500` (`error/{403,404,500}`) | Antd `Result` 展示中文提示与 `返回首页` 按钮 |
| 用户管理 | `/system/user` (`system/user/index`) | 左侧可搜索部门树（含“全部”重置）+ 右侧 `ProTable`（支持筛选折叠与列显隐配置）、行内状态 `Switch`（`id===1` 或无 `system:user:update` 禁用）、新增/编辑弹窗（含部门树选、角色/岗位多选）、改密弹窗（>=6 位）、导出 Excel（`system:user:export`）、批量导入 Excel 弹窗含模板下载与结果汇总（`system:user:import`）、删除确认（`id===1` 禁用，`system:user:delete`） |
| 角色管理 | `/system/role` (`system/role/index`) | `ProTable` CRUD（`super_admin` 编码锁定且禁删）、`菜单权限` 弹窗（支持“父子独立勾选”切换 + 半选/全选合并提交）、`数据权限` 弹窗（`sys_data_scope`，选自定义部门 `2` 时展开部门勾选树） |
| 菜单管理 | `/system/menu` (`system/menu/index`) | 树形表格、名称搜索、全部展开/折叠切换、新增/新增下级（按钮 `type===3` 隐藏）/编辑/删除；表单按目录/菜单/按钮动态联动显示 `IconPicker`/路由/组件/权限/`visible`/`keepAlive` |
| 部门管理 | `/system/dept` (`system/dept/index`) | 树形表格、名称搜索、全部展开/折叠、新增/新增下级/编辑/删除（根节点 `parentId===0` 禁删） |
| 岗位管理 | `/system/post` (`system/post/index`) | `ProTable`（`name`/`code`/`status` 筛选）+ 弹窗 CRUD（`system:post:*`） |
| 字典管理 | `/system/dict` (`system/dict/index`) | 字典类型 `ProTable` + `刷新字典缓存`（`system:dict:update` + `dictStore.invalidate()`）+ 字典项管理 `Drawer`（`680px`，含 `colorType` 预览与 CRUD，变更自动失效前端字典缓存） |
| 租户管理 | `/system/tenant` (`system/tenant/index`) | 双 Tab：`租户列表`（关联套餐名称、过期时间选择、创建时可选初始化租户管理员账号密码、`id===1` 禁删）与 `租户套餐`（包含菜单树勾选、`id===1` 禁删、增删改刷新租户套餐下拉） |
| 通知公告 | `/system/notice` (`system/notice/index`) | `ProTable`（标题/类型筛选）+ 弹窗 CRUD + `推送站内信`（`system:notice:update`，提示已推送人数） |
| 在线用户 | `/system/online` (`system/online/index`) | 用户名筛选 + 展示 `当前活跃会话数：N` + `强退` 确认（`system:online:delete`） |
| 参数配置 | `/infra/config` (`infra/config/index`) | `ProTable`（名称/键名/分类筛选）+ 弹窗 CRUD；编辑隐藏参数（`visible=false`）时清空输入框并提示“留空则保留原隐藏值”，留空提交省略 `value` 字段 |
| 审计日志 | `/infra/log` (`infra/log/index`) | 双 Tab：`操作日志`（模块/用户/方法筛选、导出 Excel、详情 `Drawer` 展示脱敏 JSON 请求参数）与 `登录日志`（用户筛选、导出 Excel） |
| 文件空间 | `/infra/file` (`infra/file/index`) | 分组切换（全部 + API 分组）、文件名搜索、网格/列表视图切换、上传按钮（`infra:file:create`，按当前分组上传）、图片放大预览（Antd `Image.PreviewGroup`）、复制完整链接、删除确认（`infra:file:delete`），分页 `12/24/48` |
| 定时任务 | `/infra/job` (`infra/job/index`) | `ProTable`（名称/状态筛选、行内启停开关）、`执行一次`（`infra:job:trigger`，提示耗时与结果）、`执行日志` Drawer（30 条）、新增/编辑弹窗（下拉加载后端 handlers） |
| 代码生成 | `/infra/codegen` (`infra/codegen/index`) | 左侧 `PostgreSQL 数据表` 列表（搜索 + 刷新 + 列数 badge），右侧预览 `共 N 个字段，生成 M 个标准模板文件`、文件 Tab 切换、深色代码块展示与一键复制 |
| 系统监控 | `/infra/monitor` (`infra/monitor/index`) | 顶部 `全链路健康` 状态与 PG/Redis 延迟、`每 10s 刷新` 开关与立即刷新、`Node.js 运行时与主机信息` 卡、`Redis 缓存与会话状态` 卡（含命中率计算）、Swagger 契约文档与 Prometheus 信息卡 |

---

## 8. 跨仓库联动与多框架部署设计

### 8.1 仓库脚本、Lint、校验与文档
1. **根 `package.json`**：
   - `typecheck` 扩展为依次校验 `backend`、`frontend`、`frontend-react`。
   - `build` 扩展为依次构建 `backend`、`frontend`、`frontend-react`。
   - 新增便捷脚本：`dev:vue`、`dev:react`、`test:e2e:react`、`build:vue`、`build:react`（保留原有 `test:e2e` 指向 Vue 以兼容既有习惯与 CI）。
   - `devDependencies` 新增 `eslint-plugin-react-hooks` 用于 React Hooks 规则校验。
2. **根 `eslint.config.mjs`**：
   - 忽略 `frontend-react/src/api/generated/**`。
   - 为 `frontend-react/src/**/*.{ts,tsx}` 与 `frontend-react/tests/**/*.ts` 配置 TS + React Hooks 规则。
   - 对 `frontend-react/src/**/*.{ts,tsx}`（排除 `src/utils/request.ts`）套用与 Vue 完全相同的 `no-restricted-imports`（禁止直接导入 `axios` 与 `@/utils/request` 的 `default`/`http`/`apiRequest`）与 `no-restricted-syntax`（禁止 `/admin-api/..` 与 `/sse?token=`）。
3. **`scripts/check-repo.mjs`**：
   - `SEED_MENUS` 叶子菜单校验同时检查 `frontend/src/views/<comp>.vue` 与 `frontend-react/src/views/<comp>.tsx`。
   - `checkDocsAndSkills` 扩展支持 `frontend-react` 的 `pnpm --dir frontend-react <script>`、路径解析与 `frontend-react/AGENTS.md`。
4. **`.gitignore`**：补充 `frontend-react/tests/e2e/.auth/` 与 `!frontend-react/.env.development`。
5. **后端 `infra/codegen`**：
   - `backend/src/modules/infra/codegen/routes.ts` 的 `generateArtifacts` 新增第 5 个模板文件 `frontend-react/src/views/biz/${routePrefix}/index.tsx`（基于 Ant Design v6 `ProTable` + `@/api` 风格，不含 `axios`）。
   - 同步更新 `backend/tests/infra-p3.test.ts`（`files.length` 更新为 `5`）与 `backend/tests/security-hardening.test.ts`（校验 React 模板合规）。
6. **文档更新**：新增 `frontend-react/AGENTS.md`，并同步更新根 `AGENTS.md`、`README.md`、`docs/architecture.md` 与 `.agents/skills/verify-change/SKILL.md` / `add-crud-module/SKILL.md` 中对双前端的说明。

### 8.2 按场景独立部署（Docker Compose & `deploy.sh`）
- `frontend-react/Dockerfile` 与 `frontend-react/nginx.conf` 与 `frontend/` 同构，独立可构建为单容器 Nginx 静态前端 + API/SSE 反向代理。
- **`docker-compose.prod.yml`**（设计方决策，向后兼容）：
  - `frontend` 服务构建上下文参数化为 `context: ./${FRONTEND_DIR:-frontend}`，默认行为与现有一模一样（部署 Vue 到 `:80`）。
  - 新增可选 `frontend-react` 服务，挂在 `profiles: ['dual']` 下，固定 `context: ./frontend-react`，映射端口 `${FRONTEND_REACT_PORT:-8080}:80`。
- **`deploy.sh` 支持 `FRONTEND` 环境变量（默认 `vue`）**：
  - `./deploy.sh` 或 `FRONTEND=vue ./deploy.sh`：仅构建并部署 Vue 到 `:80`（100% 兼容旧流程）。
  - `FRONTEND=react ./deploy.sh`：传入 `FRONTEND_DIR=frontend-react`，仅构建并部署 React 到 `:80`。
  - `FRONTEND=both ./deploy.sh`：启用 `--profile dual`，同时部署 Vue（`:80`）与 React（`:8080`），共享同一 `backend`。
- **CI（`.github/workflows/ci.yml`）**：
  - 新增 `frontend-react` Job（`install --frozen-lockfile`、`typecheck`、`build`）。
  - 在 `e2e` Job（或并行的 `e2e-react` Job）中执行 `pnpm --dir frontend-react test:e2e`，确保每次 PR 双前端全链路绿灯。

---

## 9. 验证与测试策略

1. **静态与仓库门禁**：`pnpm check:repo`、`pnpm typecheck`、`pnpm lint`、`pnpm build`、`pnpm test:backend` 全绿。
2. **React Playwright E2E（`frontend-react/tests/e2e/`）**：
   - `global.setup.ts`：登录并持久化 `tests/e2e/.auth/admin.json`。
   - `login.spec.ts`：未登录深链重定向 `/login?redirect=...`、空表单校验、登录后回跳目标页。
   - `user-crud.spec.ts`：新增用户、按用户名检索、编辑昵称、删除确认完整闭环（创建唯一测试账号并清理）。
   - `modules-smoke.spec.ts`：暗色模式 `html.dark` 切换、角色数据权限弹窗、字典项抽屉、定时任务触发、代码生成表预览、系统监控指标、在线用户页。
   - `full-ux.spec.ts`：`Ctrl+K` 命令面板跳转、TagsView 累计与关闭标签、文件空间真实上传与删除、个人中心、其余 5 个后台页面烟雾验证，并断言零 `pageerror`、零 `console.error`、零 `/admin-api/` 4xx/5xx。
3. **Vue 回归验证**：确认 `pnpm test:e2e`（Vue 版）仍全部通过。

---

## 10. 留给实现阶段的细节（Left to the Builder）

- 各个业务页面内 `ProTable` 的列宽、表单布局（单列或双列 `Row/Col`）及弹窗宽度微调。
- 欢迎大盘 7 天柱状图的具体 SVG/CSS 配色与响应式断点微调。
- Vite `manualChunks` 拆分粒度（保证无过大单 chunk 警告即可）。
- Antd v6 `ProTable` 与 Orval 生成类型之间的轻量适配器封装方式。
