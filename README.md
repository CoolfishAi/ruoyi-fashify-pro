# RuoYi-Fastify-Pro

基于 Fastify 5 + TypeScript + Drizzle ORM + PostgreSQL 16 + Redis 7 与 Vue 3 + Vite 6 + Element Plus + Tailwind CSS + Pinia + Orval 的多租户全栈管理平台。

## 快速开始（本地开发）

### 1. 启动 PostgreSQL 16（端口 5433）与 Redis 7（端口 6379）
```bash
docker compose up -d --wait
```

### 2. 启动后端（Swagger: http://127.0.0.1:3000/docs）
```bash
cd backend
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

### 3. 启动前端（http://127.0.0.1:5173）
```bash
cd frontend
pnpm install
pnpm dev
```

默认平台管理员账号：租户 `1`（默认租户），用户名 `admin`，密码 `admin123`。

## OpenAPI 类型同步与自动化测试

- 由后端 Swagger 自动生成前端强类型 API 客户端：`cd frontend && pnpm gen:api`
- 后端集成测试（含认证轮换、黑名单、多租户隔离、数据权限、存储、定时任务与代码生成）：`cd backend && pnpm test`
- 前端端到端测试（Playwright）：`cd frontend && pnpm test:e2e`

## 生产部署与监控

生产编排要求在环境变量或 `.env` 中显式设置 `POSTGRES_PASSWORD`、`REDIS_PASSWORD`、`JWT_ACCESS_SECRET` 与 `JWT_REFRESH_SECRET`。

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.monitor.yml up -d
```
