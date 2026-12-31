# RuoYi-Fastify-Pro

基于 Fastify 5、TypeScript、Drizzle ORM、PostgreSQL 16、Redis 7 的多租户全栈后台管理系统，内置双前端可选：**Vue 3 + Element Plus (`frontend/`)** 与 **React 19 + Ant Design v6 (`frontend-react/`)**。

## 文档入口

- Agent 协作规则与工作流索引见 [AGENTS.md](./AGENTS.md)（后端规则见 [backend/AGENTS.md](./backend/AGENTS.md)，Vue 前端规则见 [frontend/AGENTS.md](./frontend/AGENTS.md)，React 前端规则见 [frontend-react/AGENTS.md](./frontend-react/AGENTS.md)）。
- 活架构与权限、数据表、缓存全景参考见 [docs/architecture.md](./docs/architecture.md)。

## 快速开始（本地开发）

### 1. 启动 PostgreSQL 16 与 Redis 7

```bash
docker compose up -d --wait
```

PostgreSQL 映射宿主机 `127.0.0.1:5433`，Redis 7（需 >= 6.2 以支持 `GETDEL`）映射 `127.0.0.1:6379`。若宿主机 `6379` 已被其他 Redis 7 容器占用，可只启动 PostgreSQL（`docker compose up -d --wait postgres`）并复用现有 Redis，切勿在共享 Redis 上执行 `FLUSHDB` 或 `FLUSHALL`。

### 2. 安装依赖并初始化数据库

```bash
pnpm install
pnpm --dir backend install
pnpm --dir frontend install
pnpm --dir frontend-react install
pnpm db:migrate
pnpm db:seed
```

首次运行前将 `backend/.env.example` 复制为 `backend/.env`（确认 `DATABASE_URL` 端口为 `5433`）。根目录 `pnpm install` 用于安装全仓 ESLint 依赖。数据库结构变更一律使用版本化迁移（`pnpm --dir backend db:generate` 后运行 `pnpm db:migrate`），不要使用 `db:push` 交付变更。

### 3. 启动前后端开发服务

```bash
# 后端 (API: http://127.0.0.1:3000, Swagger: http://127.0.0.1:3000/docs)
pnpm --dir backend dev

# Vue 前端 (http://127.0.0.1:5173)
pnpm dev:vue

# React 前端 (http://127.0.0.1:5174)
pnpm dev:react
```

务必通过 `pnpm --dir backend dev` 或 `pnpm --dir backend start` 以 `backend/` 为工作目录启动后端，避免在仓库根目录直接运行 `node` 漏加载 `backend/.env`。

默认平台管理员账号为租户 `1`，用户名 `admin`，密码 `admin123`。

## 验证与自动化测试

仓库根目录提供跨平台统一命令入口（保留两个子包的独立 lockfile 结构）：

```bash
# 仓库结构、注册表与 AI 文档一致性检查
pnpm check:repo

# 前后端静态检查与类型检查
pnpm typecheck
pnpm lint

# 后端集成测试 (依赖 5433 PG 与 6379 Redis, 自动设置 NODE_ENV=test)
pnpm test:backend

# React 前端单元测试
pnpm test:react

# 全量本地验证 (check:repo + typecheck + lint + test:backend + build)
pnpm verify

# 前端 Playwright E2E 测试 (需先确保后端 3000 端口运行)
pnpm test:e2e
pnpm test:e2e:react
```

## 生产部署与监控

```bash
# 一键部署（默认 Vue；支持 FRONTEND=vue|react|both）
bash deploy.sh
FRONTEND=react bash deploy.sh
FRONTEND=both bash deploy.sh   # Vue 占 :80，React 占 :${FRONTEND_REACT_PORT:-8080}

# 启动 Prometheus (9090) 与 Grafana (3001) 监控栈
docker compose -f docker-compose.monitor.yml up -d
```
