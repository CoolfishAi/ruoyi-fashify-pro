# RuoYi-Fastify-Pro

基于 **Fastify 5 + TypeScript + Drizzle ORM + PostgreSQL 16 + Redis 7** 与 **Vue 3 + Vite + Element Plus + Tailwind CSS** 的企业级全栈脚手架。

## 快速开始（本地开发）

### 1. 启动数据库与缓存
```bash
docker compose up -d --wait
```

### 2. 启动后端（Swagger: http://127.0.0.1:3000/docs）
```bash
cd backend
cp .env.example .env
pnpm install
pnpm db:push
pnpm db:seed
pnpm dev
```

### 3. 启动前端（http://127.0.0.1:5173）
```bash
cd frontend
pnpm install
pnpm dev
```

默认管理员账号：**租户 `1` / `admin` / `admin123`**

## 自动化测试

- 后端集成测试：`cd backend && pnpm test`
- 前端 E2E 测试：`cd frontend && pnpm test:e2e`

## 生产部署与监控

```bash
# 启动生产服务
docker compose -f docker-compose.prod.yml up -d --build

# 启动 Prometheus (9090) + Grafana (3001) 监控栈
docker compose -f docker-compose.monitor.yml up -d
```
