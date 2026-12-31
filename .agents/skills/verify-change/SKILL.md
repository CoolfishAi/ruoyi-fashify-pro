---
name: verify-change
description: Run the exact minimum verification suite by change scope and troubleshoot local PostgreSQL, Redis, backend, and Playwright E2E failures in ruoyi-fastify-pro.
---

# Verify change

Run checks from the repository root. Pick the row matching your diff and run every command in that row until exit code is `0`.

## 1. Prerequisites

Start local databases before backend migration, seed, or integration tests:

```bash
docker compose up -d --wait
```

Ensure `backend/.env` exists (copy from `backend/.env.example` if missing) and points to `127.0.0.1:5433` (PostgreSQL) and `127.0.0.1:6379` (Redis).

## 2. Scope matrix

| Change scope | Required commands |
| --- | --- |
| Docs, skills, or repo scripts only | `pnpm check:repo` |
| Backend code only (`backend/src/**`, `backend/tests/**`) | `pnpm check:repo`, `pnpm --dir backend typecheck`, `pnpm lint`, `pnpm test:backend`, `pnpm --dir backend build` |
| Frontend code only (`frontend/src/**`) | `pnpm check:repo`, `pnpm --dir frontend typecheck`, `pnpm lint`, `pnpm --dir frontend build` |
| Drizzle schema, migration, or seed | `pnpm check:repo`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm --dir backend typecheck`, `pnpm test:backend`, `pnpm --dir backend build` |
| Full stack, auth, routing, or pre-PR gate | `pnpm verify` plus `pnpm test:e2e` (with backend running on `127.0.0.1:3000`) |

## 3. Running Playwright E2E cleanly

1. Confirm `http://127.0.0.1:3000/health` returns `{"status":"ok",...}`. If not, start the backend with `pnpm --dir backend dev` (or `node backend/dist/server.js`) in a separate process.
2. Run `pnpm test:e2e`. `frontend/playwright.config.ts` starts an isolated Vite server on `127.0.0.1:5179` with `--strictPort` and tears it down after the run.

## 4. Common failure triage

- **`ECONNREFUSED 127.0.0.1:5433` or `6379`**: Run `docker compose up -d --wait` and verify `backend/.env` uses port `5433` (not `5432`).
- **PostgreSQL `23505` on `id` primary key right after seed**: A table with explicit `id` inserts in `backend/src/framework/database/seed.ts` is missing from `seededTables`. Run `pnpm check:repo` to locate it.
- **Playwright fails with port `5179` in use**: Another Vite process is bound to `5179`. Stop it or override `PLAYWRIGHT_PORT` and `PLAYWRIGHT_BASE_URL`.
- **Backend tests fail with pool already ended**: Verify tests run through `pnpm test:backend` (`vitest.config.ts` sets `NODE_ENV: 'test'` and `fileParallelism: false`, which tells `backend/src/app.ts` not to call `pool.end()` on `app.close()`).
- **`pnpm check:repo` fails on broken doc path or script**: Fix the referenced file path, script name, export in `backend/src/framework/database/schema.ts`, or registration in `backend/src/framework/module-loader.ts`.
