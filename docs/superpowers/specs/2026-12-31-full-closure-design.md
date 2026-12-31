> [!WARNING]
> **历史设计草案（已归档，非现行契约）**
> 本文档记录了早期阶段的构想，已与当前代码发生显著分叉，包括但不限于：数据库已演进为 20 张表而非 12 张；Redis key 统一为 `ruoyi:*` 命名空间；仓储与鉴权收口在 `backend/src/framework/database/tenant-repository.ts` 与 `backend/src/framework/security/`；路由统一注册在 `backend/src/framework/module-loader.ts`；SSE 已改为 `POST /sse-ticket` 加 `GET /sse?ticket=` 一次性凭证模式；旧 `apply-batch-*.mjs` 与 `cd.yml` 已清理。
> 现行规则与架构以根目录 `AGENTS.md` 和 `docs/architecture.md` 为准。

# RuoYi-Fastify-Pro 全功能闭环与交付设计稿

## 1. 目标与背景

将当前已完成基础框架与 10 个基础管理页面的 `ruoyi-fastify-pro`（Fastify 5 + Drizzle ORM + PostgreSQL 16 + Redis 7 + Vue 3 + Element Plus + Pinia），通过 4 个自包含、可独立验证的波次补齐所有未闭环功能、RBAC 权限体系、空占位模块、全量自动化测试与交付文档，达到可运行、可测、可构建的完整交付态。

### Goals
- **Wave 1（半成品闭环）**：操作日志自动落库、站内信 + SSE 实时推送前后端贯通、字典数据项管理、系统监控健康检查接口修复。
- **Wave 2（RBAC 权限完整化）**：用户编辑/改密/分配角色、角色分配菜单权限树、完整菜单种子与按角色动态菜单、前端动态侧边栏 + `v-permission` 按钮指令。
- **Wave 3（剩余占位模块与基础能力）**：Redis 在线会话管理与强制下线 + 登录失败锁定、个人中心（资料编辑与修改密码）、手机号/邮箱脱敏工具、多租户基础仓储与 `config`/`tenant` Service 层封装、清理冗余空文件。
- **Wave 4（测试与交付收尾）**：后端全模块 Vitest 集成测试、前端核心业务链路 Playwright E2E 扩展、清理根目录 17 个 `apply-batch-*.mjs`、补全 `README.md` 与 `.github/workflows/cd.yml`、通过前后端 `typecheck` / `build` / 测试门禁。

### Non-Goals & Anti-Goals
- 不做破坏性数据库表结构迁移：复用已建好的 12 张 PostgreSQL 表，确保现有数据与种子脚本幂等兼容。
- 不引入新第三方重型依赖（如新的 UI 库、消息队列、图表库）。
- 不强行 `git init` 或推送远端；不终止或干扰宿主机的其他项目服务（如占用 `5173` 端口的 `h5-games`）。
- 避免为凑文件数保留重复路由文件（如空的 `backend/src/modules/infra/log/operate-log-routes.ts` 直接删除，统一由 `log/routes.ts` 维护）。

## 2. 全局约束与现状基线

- **技术栈**：Backend Node 22 + Fastify 5 + `fastify-type-provider-zod` + Drizzle ORM (`pg`) + `ioredis` + Vitest；Frontend Vue 3 + TypeScript + Element Plus + Pinia + Vue Router 4 + Vite 6 + Playwright。
- **统一响应格式**：`{ code: 0, data, msg: 'ok' }`（分页 `data: { list, total }`），业务异常抛出 `BizError(code, message, statusCode)`，未登录 `401`、无权限 `403`。
- **多租户隔离**：业务表含 `tenant_id` 的均通过 `getCurrentTenantId()` 过滤，查询排除 `deleted = true`。
- **种子脚本幂等**：`backend/src/framework/database/seed.ts` 必须使用 `onConflictDoNothing()` 并在末尾同步所有显式插 ID 表的 PostgreSQL `serial` 序列。
- **脱敏约定（已选默认）**：用户分页列表默认返回脱敏后的 `mobile` / `email`（如 `138****8000`、`ad***@ruoyi-fastify.dev`）；单个用户详情接口（供编辑弹窗回填）与个人中心接口返回明文，避免编辑保存时把星号写回数据库。
- **构建与测试门禁**：每波结束后均通过 `backend` (`pnpm typecheck`、`pnpm test`) 与 `frontend` (`pnpm typecheck`、`pnpm test:e2e`)；Wave 4 额外验证 `backend` 与 `frontend` `pnpm build`。
- **重要运行环境约束**：本机运行中的 `backend` dev 服务（`127.0.0.1:3000`）由 `tsx watch` 自动重载；前端 E2E 通过 `playwright.config.ts` 自动拉起 `127.0.0.1:5179` 的 Vite `webServer` 代理到 `127.0.0.1:3000`。

## 3. 方案对比与决策

- **方案 A（已选）：分 4 波次（Wave 1→4）递进交付**
  - 每波有清晰前后端边界与独立测试闭环，降低跨模块回归排查成本。
- **方案 B（否决）：单次大改动全部写完再统一联调**
  - 跨越 30+ 文件且涉及鉴权/动态菜单/Redis 会话，失败时定位困难。
- **方案 C（否决）：仅补可见 UI 页面、跳过仓储/Service 与测试清理**
  - 无法满足 1/2/3/4 全闭环目标，仍遗留大量 0 字节空文件。

## 4. 分波次详细设计

### Wave 1：半成品闭环

1. **操作日志自动采集**
   - 在 `backend/src/app.ts` 通过 `onRequest` 记录请求起始时间戳，在 `onResponse` 针对 `/admin-api/` 下非 `GET`/`OPTIONS`/`HEAD` 请求（且非 `/admin-api/infra/log` 自身）异步写入 `infra_operate_log`（提取 `userId`、`tenantId`、模块名=路径第 2~3 段、`method`、`url`、`duration`、`resultCode`=HTTP 状态码或业务状态码、`detail` 脱敏摘要，写入异常只打 warn 日志绝不阻断主请求）。
   - 删除冗余空文件 `backend/src/modules/infra/log/operate-log-routes.ts`。
   - 保留 `GET /admin-api/infra/log/page` 并支持按 `module`、`method` 可选筛选。

2. **站内信 + SSE 实时推送闭环**
   - 填充 `backend/src/modules/system/notify/`：
     - `dto.ts`：Zod schema（`sendNotifySchema`、`notifyPageQuerySchema`、`markReadSchema`）。
     - `service.ts`：封装列表查询、未读数查询、发送站内信（落库 `sys_notify_message` 并调用 `sseManager.sendToUser(userId, 'notify', payload)`）、单条已读、全部已读。
     - `routes.ts`（前缀 `/admin-api/system/notify`）：
       - `GET /my-list`（认证即可，返回当前用户最新 50 条及未读数）
       - `POST /send`（权限 `system:notify:send`，支持指定 `userId` 或向当前租户全部有效用户发送）
       - `PUT /read`（单条已读 `?id=`）与 `PUT /read-all`（全部已读）
     - `sse-routes.ts`（挂在 `/admin-api/system/notify` 下的 `GET /sse`）：从 `querystring.token` 校验 JWT（因浏览器 `EventSource` 无法自定义 `Authorization` 头），校验通过后返回 `Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`，调用 `reply.hijack()` 并注册到 `sseManager`，每 25 秒发心跳注释 `: ping\n\n`，在 `request.raw.on('close')` 清理定时器并移除连接。
   - 在 `backend/src/app.ts` 注册 `notifyRoutes` 与 `notifySseRoutes`（前缀 `/admin-api/system/notify`）。
   - 前端打通：
     - `frontend/src/store/modules/notify.ts` 增加 `fetchMyMessages()`、`markRead(id)`、`markAllRead()` 对接后端持久化接口。
     - `frontend/src/layout/index.vue` 挂载时调用 `notifyStore.fetchMyMessages()` 与 `useSse().connect()`，登出时 `disconnect()` 并重置 store。
     - `frontend/src/layout/components/NotifyBell.vue` 支持点击单条标为已读、全部已读、以及新增「发送测试通知」弹窗（或在独立 `/system/notify` 页面支持发送站内信，供管理员与 E2E 验证实时推送）。设计决策：在 `NotifyBell.vue` 中展示已读/未读同步，同时新增简化版 `/system/notify` 站内信管理页，支持发消息给指定用户并实时看到铃铛未读数 +1。

3. **字典数据项 CRUD**
   - 实现 `backend/src/modules/system/dict/data-routes.ts` 并合并注册到 `/admin-api/system/dict`：
     - `GET /data/list?dictType=xxx`（权限 `system:dict:query`，按 `sort ASC, id ASC` 返回）
     - `POST /data/create`（权限 `system:dict:create`）
     - `PUT /data/update`（权限 `system:dict:update`）
     - `DELETE /data/delete?id=`（权限 `system:dict:delete`）
   - 更新 `frontend/src/views/system/dict/index.vue`：字典类型表增加「编辑」与「字典数据」按钮，点击「字典数据」打开 `el-drawer` 管理该 `dictType` 下的 `sys_dict_data`（增删改查）。

4. **系统监控接口与前端修复**
   - 实现 `backend/src/modules/infra/monitor/routes.ts`（前缀 `/admin-api/infra/monitor`）：
     - `GET /health`（认证即可，返回 `{ status: 'ok', uptime, memoryUsage, nodeVersion, db: 'up'|'down', redis: 'up'|'down', timestamp }`）。
   - 更新 `frontend/src/views/infra/monitor/index.vue` 改调 `request.get('/infra/monitor/health')`，展示服务、PostgreSQL、Redis 状态及运行时长/内存占用，彻底消除 `/admin-api/../health` 路径绕过代理的问题。

### Wave 2：RBAC 权限体系完整化

1. **后端用户与角色权限接口扩展**
   - `backend/src/modules/system/user/routes.ts` 增加：
     - `GET /get?id=`（权限 `system:user:query`，返回明文用户详情及已绑定的 `roleIds: number[]`）
     - `PUT /update`（权限 `system:user:update`，更新 `nickname`、`deptId`、`mobile`、`email`、`status`；禁止把 `admin` 设为停用）
     - `PUT /update-password`（权限 `system:user:update-password`，bcrypt 哈希更新密码）
     - `GET /list-roles?userId=` & `PUT /assign-role`（权限 `system:permission:assign-user-role`，事务替换 `sys_user_role`）
   - `backend/src/modules/system/role/routes.ts` 增加：
     - `GET /simple-list`（认证即可，返回启用状态的 `{ id, name, code }[]`，供分配角色下拉框使用）
     - `GET /menu-ids?roleId=`（权限 `system:role:query`，返回 `number[]`）
     - `PUT /assign-menu`（权限 `system:permission:assign-role-menu`，事务替换 `sys_role_menu`）
   - `backend/src/modules/system/auth/routes.ts` 升级 `GET /get-permission-info`：
     - `super_admin` 返回全部启用目录/菜单（`type IN (1, 2)`）构建的树（按 `sort ASC, id ASC`）及 `['*:*:*']`。
     - 普通角色仅返回其绑定的 `sys_role_menu` 对应目录/菜单（自动补全父级目录以防孤儿节点）及实际按钮权限码集合。

2. **完整菜单种子与序列对齐**
   - 更新 `backend/src/framework/database/seed.ts`，补齐完整菜单树（固定 ID，幂等 `onConflictDoNothing` + `setval`）：
     - `首页大盘 (/dashboard)`
     - `系统管理 (/system)`：用户管理（含查询/新增/编辑/删除/改密/分配角色按钮权限）、角色管理（含增删改查/分配菜单按钮权限）、菜单管理、部门管理、字典管理、租户管理、站内信管理 (`/system/notify`)、在线用户 (`/system/online`)
     - `基础设施 (/infra)`：参数配置、操作日志、系统监控
   - 为确保现有已部署库升级后菜单不缺失，重新运行 `pnpm db:seed` 即可无损补齐新菜单。

3. **前端动态侧边栏与 `v-permission` 指令**
   - `frontend/src/router/guard.ts`：已登录且 `!permissionStore.loaded` 时拉取 `permissionStore.fetchPermissionInfo()`（失败返回 401 时清理 token 跳 `/login`）。
   - `frontend/src/layout/index.vue`：侧边栏改为直接渲染 `permissionStore.menus`（后端已按 `sort` 排好树结构，且过滤掉 `type === 3` 按钮节点）。
   - 新增 `frontend/src/directives/permission.ts` 并在 `main.ts` 全局注册 `v-permission`：支持字符串或字符串数组，满足 `permissions.includes('*:*:*')` 或包含任一指定权限码时保留节点，否则从 DOM 移除。
   - 升级 `frontend/src/views/system/user/index.vue`（新增编辑、重置密码、分配角色弹窗，并加 `v-permission`）与 `frontend/src/views/system/role/index.vue`（新增「分配权限」弹窗，使用 `el-tree` 勾选菜单树）。

### Wave 3：剩余占位模块与基础能力

1. **Redis 在线会话、强制下线与登录安全（`auth/security.ts` + `online/routes.ts`）**
   - 实现 `backend/src/modules/system/auth/security.ts`：
     - **登录防爆破**：Redis key `auth:fail:${tenantId}:${username}`，15 分钟内连续失败 ≥ 5 次锁定并返回 `BizError(1002000001, '账号登录失败次数过多，请稍后再试')`，登录成功时清除计数。
     - **在线会话管理**：登录签发 JWT 时在 payload 中注入唯一 `jti`（`crypto.randomUUID()`），同时写 Redis `auth:session:${jti}`（JSON 存 `jti, userId, username, tenantId, ip, userAgent, loginTime`，TTL 与 JWT 过期时间一致，默认 2 小时）并维护索引 Set `auth:sessions:${tenantId}`。
     - 提供 `createSession`、`verifySession`、`removeSession`、`listSessions`、`forceLogout` 函数。
   - 更新 `backend/src/framework/security/auth.ts` 的 `authenticate`：JWT 验签通过后，若 payload 含 `jti`，校验 Redis 中 `auth:session:${jti}` 存在（不存在则抛 401「会话已失效，请重新登录」），同步兼容测试/SSE 校验。
   - 更新 `POST /admin-api/system/auth/logout`：认证后删除当前 `jti` 会话，使 token 立即失效。
   - 实现 `backend/src/modules/system/online/routes.ts`（前缀 `/admin-api/system/online`）：
     - `GET /list`（权限 `system:online:query`，返回当前租户活跃在线会话并清理已过期 `jti`）
     - `DELETE /force-logout?jti=`（权限 `system:online:force-logout`，删除目标会话并关闭其 SSE 连接）
   - 前端新增 `frontend/src/views/system/online/index.vue` 与路由 `/system/online`。

2. **个人中心与修改密码（`user/profile-routes.ts`）**
   - 实现 `backend/src/modules/system/user/profile-routes.ts`（挂在 `/admin-api/system/user/profile`）：
     - `GET /get`（认证即可，返回当前用户完整资料与角色名列表，明文手机号/邮箱）
     - `PUT /update`（修改自身 `nickname`、`mobile`、`email`）
     - `PUT /update-password`（校验旧密码 + 新密码长度 ≥ 6，更新哈希）
   - 前端新增 `frontend/src/views/profile/index.vue` 与路由 `/profile`，在顶栏点击用户名进入个人中心。

3. **数据脱敏工具与多租户仓储 / Service 抽离**
   - 实现 `backend/src/framework/utils/desensitize.ts`：`maskMobile(mobile)`（11 位手机号保留前 3 后 4，如 `138****8000`）、`maskEmail(email)`（保留前缀前 2 位与域名，如 `ad***@ruoyi-fastify.dev`）、`maskUserListItem(user)`。应用于 `GET /admin-api/system/user/page` 列表返回，不影响 `GET /get` 与 `profile/get`。
   - 实现 `backend/src/framework/database/base-repository.ts`：提供通用的多租户过滤辅助（`tenantNotDeletedWhere`、`paginateQuery`、`softDeleteById`），避免各模块手写重复样板。
   - 实现 `backend/src/modules/infra/config/service.ts` 与 `backend/src/modules/system/tenant/service.ts`（接入 `config/routes.ts` 与 `tenant/routes.ts`，其中 `configService` 增加按 key 读取配置及 Redis 缓存清理，`tenantService` 增加租户状态校验与更新接口）。

### Wave 4：测试、清理与交付收尾

1. **后端 Vitest 全模块集成测试**
   - 保留 `backend/tests/auth.test.ts`，新增集成测试文件覆盖：
     - `backend/tests/rbac-user-role.test.ts`：用户 CRUD/脱敏/编辑/改密/分配角色、角色分配菜单、普通用户登录后的动态权限过滤与 403 越权拦截。
     - `backend/tests/system-infra.test.ts`：字典类型与数据项、参数配置与租户 Service、操作日志自动采集验证、站内信发送/已读/SSE 握手、在线会话查询与强制下线、个人中心修改资料与密码、登录失败锁定逻辑。
   - 每个测试用例独立清理所造测试数据，保证重复运行幂等。

2. **前端 Playwright E2E 扩充**
   - 保留并确保 `login.spec.ts`、`user-crud.spec.ts` 通过。
   - 新增 `frontend/tests/e2e/full-flows.spec.ts` 覆盖：动态菜单展示、角色分配权限、字典数据抽屉增删、站内信发送与实时推送通知、个人中心资料查看、操作日志出现新记录、监控页健康状态为「运行正常」。

3. **清理与交付文档**
   - 删除根目录 17 个 `apply-batch-*.mjs` 临时脚本。
   - 核查仓库中已无 0 字节无用占位文件。
   - 编写完整 `README.md`（架构图、技术栈、本地开发/数据库初始化/测试命令、Docker 部署说明、默认账号与功能清单）。
   - 补全 `.github/workflows/cd.yml`（构建并发布前后端 Docker 镜像至 GHCR，支持手动触发与 tag 触发）。
   - 执行最终全量验证：后端 `pnpm typecheck`、`pnpm test`、`pnpm build`；前端 `pnpm typecheck`、`pnpm build`、`pnpm test:e2e`。

## 5. 留给实施者的自主决定项

- 组件具体样式细节（Tailwind class、表格列宽、弹窗宽度）沿用现有 Element Plus + Tailwind 风格即可。
- 操作日志 `detail` 字段截取长度上限（建议 ≤ 500 字符且过滤 `password`、`oldPassword`、`newPassword` 等敏感键）。
- 后端集成测试的拆分粒度（只要覆盖第 4 节 Wave 4 所列全部接口与异常路径即可）。
