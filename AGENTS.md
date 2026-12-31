# RuoYi-Fastify-Pro Agent Guide

This repository contains two independent pnpm packages (`backend/` and `frontend/`) with separate lockfiles and no pnpm workspace. Root `package.json` is a thin command runner.

## Source of truth order

1. Live code, Drizzle schema, and tests.
2. Root `AGENTS.md`, `backend/AGENTS.md`, and `frontend/AGENTS.md`.
3. Living architecture reference in `docs/architecture.md`.
4. Quickstart in `README.md`.
5. `docs/superpowers/specs/` contains archived historical design drafts. Never treat files under `docs/superpowers/specs/` as current contracts.

## Local environment and ports

Start infrastructure first with `docker compose up -d --wait`.

| Service | Address | Notes |
| --- | --- | --- |
| PostgreSQL 16 | `127.0.0.1:5433` | Host port is `5433`, mapped to container `5432` in `docker-compose.yml` |
| Redis 7 | `127.0.0.1:6379` | Sessions, blacklist, permission cache, dict cache, SSE Pub/Sub, job locks |
| Backend API | `127.0.0.1:3000` | Swagger `/docs`, health `/health`, Prometheus `/metrics` |
| Frontend dev | `127.0.0.1:5173` | Vite proxies `/admin-api` and `/health` to `127.0.0.1:3000` |
| Playwright E2E | `127.0.0.1:5179` | Starts isolated Vite server with `--strictPort`; requires backend on `3000` |

Default platform admin credentials after seed: tenant `1`, username `admin`, password `admin123`.

## Canonical commands

Run from repository root unless noted.

| Command | Purpose |
| --- | --- |
| `pnpm check:repo` | Verify schema exports, route registration, seed sequences, and AI doc links |
| `pnpm typecheck` | Run `tsc --noEmit` in `backend/` and `vue-tsc --noEmit` in `frontend/` |
| `pnpm lint` | Run ESLint across `backend/src`, `backend/tests`, and `frontend/src` |
| `pnpm db:migrate` | Apply versioned Drizzle SQL migrations in `backend/drizzle/` |
| `pnpm db:seed` | Run idempotent seed and PostgreSQL `setval` sequence sync |
| `pnpm test:backend` | Run backend Vitest integration suite against real PG `5433` and Redis `6379` |
| `pnpm test:e2e` | Run Playwright E2E tests (requires backend running on `127.0.0.1:3000`) |
| `pnpm build` | Build both `backend/` and `frontend/` |
| `pnpm verify` | Run `check:repo`, `typecheck`, `lint`, `test:backend`, and `build` |

## Cross-stack non-negotiable rules

1. **Multi-tenant and platform isolation.** Tables with `tenantColumns` must filter through `tenantWhere()`. Platform tables with `baseColumns` must filter through `notDeletedWhere()`, and platform-only mutations must guard with `requirePlatformAdmin()`.
2. **Versioned database migrations only.** Never use `pnpm --dir backend db:push` to deliver schema changes. Edit `schema.ts`, run `db:generate`, review SQL under `backend/drizzle/`, and apply with `pnpm db:migrate`.
3. **Single registries stay in sync.** Every `backend/src/modules/**/schema.ts` must be exported from `backend/src/framework/database/schema.ts`. Every `backend/src/modules/**/routes.ts` must be registered in `backend/src/framework/module-loader.ts`. Every table inserted with explicit `id` in `backend/src/framework/database/seed.ts` must appear in `seededTables`.
4. **Invalidate Redis caches on mutation.** Changing users, roles, menus, tenants, tenant packages, or dicts must clear the corresponding `ruoyi:*` keys defined in `backend/src/framework/security/constants.ts`.
5. **Typed envelope and serialization.** Backend routes declare `okSchema` or `pageSchema` responses and format timestamps with `toIso()`. Business errors throw `BizError`. Frontend calls use `http` from `frontend/src/utils/request.ts` (single type argument, unwraps `code === 0`).
6. **Verify before reporting done.** Run `pnpm check:repo` and the scope-matched checks in `.agents/skills/verify-change/SKILL.md`.

## Scoped rules

- Read `backend/AGENTS.md` before editing `backend/`.
- Read `frontend/AGENTS.md` before editing `frontend/`.

## On-demand workflow skills

Load only the skill that matches your task.

| Task | Skill path |
| --- | --- |
| Add a new full-stack CRUD module or resource | `.agents/skills/add-crud-module/SKILL.md` |
| Change Drizzle schema, SQL migrations, or seed data | `.agents/skills/db-migration-and-seed/SKILL.md` |
| Run scoped verification and troubleshoot local env | `.agents/skills/verify-change/SKILL.md` |
| Review a diff or PR for security and contract regressions | `.agents/skills/review-pr/SKILL.md` |
