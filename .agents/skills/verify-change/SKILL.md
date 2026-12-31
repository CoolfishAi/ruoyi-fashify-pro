---
name: verify-change
description: Run the exact minimum verification suite by change scope and troubleshoot local PostgreSQL, Redis, backend, and Playwright E2E failures in ruoyi-fastify-pro.
---

# Verify change

Run checks from the repository root. Pick the row matching your diff and run every command in that row until exit code is `0`.

## 1. Prerequisites

1. Run `pnpm install` at repository root once if `node_modules` is missing (required for `pnpm lint`).
2. Check running containers with `docker ps` before starting local databases:
   - If neither `5433` nor `6379` is running, run `docker compose up -d --wait`.
   - If another host container already binds `6379` (Redis 7 >= 6.2), start only PostgreSQL via `docker compose up -d --wait postgres` and reuse the running Redis. Never run `FLUSHDB` or `FLUSHALL` on a shared Redis; clear only `ruoyi:*` keys.
3. Ensure `backend/.env` exists (copy from `backend/.env.example` if missing) with `DATABASE_URL` on port `5433` and `REDIS_URL` on `6379`.

## 2. Scope matrix

| Change scope | Required commands |
| --- | --- |
| Docs, skills, or repo scripts only | `pnpm check:repo`, `pnpm lint` |
| Backend code only (`backend/src/**`, `backend/tests/**`) | `pnpm check:repo`, `pnpm --dir backend typecheck`, `pnpm lint`, `pnpm test:backend`, `pnpm --dir backend build` |
| Frontend code only (`frontend/src/**`) | `pnpm check:repo`, `pnpm --dir frontend typecheck`, `pnpm lint`, `pnpm --dir frontend build` |
| React frontend code only (`frontend-react/src/**`) | `pnpm check:repo`, `pnpm --dir frontend-react typecheck`, `pnpm lint`, `pnpm --dir frontend-react test`, `pnpm --dir frontend-react build` |
| Drizzle schema, migration, or seed | `pnpm check:repo`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm --dir backend typecheck`, `pnpm test:backend`, `pnpm --dir backend build` |
| Full stack, auth, routing, or pre-PR gate | `pnpm verify`, `pnpm test:react`, plus `pnpm test:e2e` and `pnpm test:e2e:react` (with backend running on `127.0.0.1:3000`) |

## 3. Running Playwright E2E cleanly

1. Confirm `http://127.0.0.1:3000/health` returns `{"status":"ok",...}`.
2. If backend is not running, start it with `pnpm --dir backend dev` (or `pnpm --dir backend start` after build) so `process.cwd()` is `backend/` and `backend/.env` loads properly. Never run `node backend/dist/server.js` from repository root.
3. Run `pnpm test:e2e`. `frontend/playwright.config.ts` starts an isolated Vite server on `127.0.0.1:5179` (`--strictPort`) and tears it down afterward.

## 4. Common failure triage

- **`ECONNREFUSED 127.0.0.1:5433` or `6379`**: Run `docker ps`. Start missing services (`docker compose up -d --wait` or `docker compose up -d --wait postgres`) and verify `backend/.env` points to `5433`, not `5432`.
- **Docker port `6379` already allocated**: Another container on the host owns `6379`. Start only `docker compose up -d --wait postgres` and reuse the existing Redis 7 (>= 6.2).
- **Redis `ERR unknown command 'GETDEL'`**: Atomic token consumption in `backend/src/framework/security/session.ts` and `sse-manager.ts` requires Redis >= 6.2.
- **PostgreSQL `23505` on `id` primary key right after seed**: A table with explicit `id` inserts in `backend/src/framework/database/seed.ts` is missing from `seededTables`. Run `pnpm check:repo`.
- **Playwright fails with port `5179` in use**: Stop the conflicting Vite process or override `PLAYWRIGHT_PORT` and `PLAYWRIGHT_BASE_URL`.
- **Backend tests fail with pool already ended**: Run tests through `pnpm test:backend` so `vitest.config.ts` sets `NODE_ENV: 'test'` and `fileParallelism: false`.
- **`pnpm check:repo` fails**: Follow the category tag (`[schema]`, `[routes]`, `[seed]`, `[redis]`, `[soft-delete]`, `[drizzle]`, `[docs]`, `[skills]`) and fix the exact file reported.
