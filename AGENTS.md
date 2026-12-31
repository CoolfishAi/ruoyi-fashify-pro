# RuoYi-Fastify-Pro Agent Guide

This repository contains three independent pnpm packages (`backend/`, `frontend/`, and `frontend-react/`) with separate lockfiles and no pnpm workspace. Root `package.json` holds ESLint and thin root scripts (run `pnpm install` at root once before `pnpm lint`).

## Source of truth order

1. Live code, Drizzle schema, and tests.
2. Root `AGENTS.md`, `backend/AGENTS.md`, `frontend/AGENTS.md`, and `frontend-react/AGENTS.md`.
3. Living architecture reference in `docs/architecture.md`.
4. Quickstart in `README.md`.

## Local environment and ports

Start infrastructure with `docker compose up -d --wait` (if another host container already binds `6379`, start only `docker compose up -d --wait postgres` and reuse local Redis 7 without running `FLUSHDB`/`FLUSHALL`).

| Service | Address | Notes |
| --- | --- | --- |
| PostgreSQL 16 | `127.0.0.1:5433` | Host port is `5433`, mapped to container `5432` in `docker-compose.yml` |
| Redis 7 (>= 6.2) | `127.0.0.1:6379` | Sessions, blacklist, permission/dict caches, atomic `GETDEL` tokens, SSE Pub/Sub, job locks |
| Backend API | `127.0.0.1:3000` | Start via `pnpm --dir backend dev` or `pnpm --dir backend start` so `cwd` is `backend/` |
| Frontend dev (Vue) | `127.0.0.1:5173` | Vite proxies `/admin-api` and `/health` to `127.0.0.1:3000` |
| Frontend dev (React) | `127.0.0.1:5174` | Vite proxies `/admin-api` and `/health` to `127.0.0.1:3000` |
| Playwright E2E (Vue) | `127.0.0.1:5179` | Starts isolated Vite server with `--strictPort`; requires backend on `3000` |
| Playwright E2E (React) | `127.0.0.1:5180` | Starts isolated Vite server with `--strictPort`; requires backend on `3000` |

Default platform admin credentials after seed: tenant `1`, username `admin`, password `admin123`.

## Canonical commands

Run from repository root unless noted.

| Command | Purpose |
| --- | --- |
| `pnpm check:repo` | Verify schema exports, route registration, seed sequences/views (Vue & React), Redis keys, soft-delete, env docs, and AI docs |
| `pnpm typecheck` | Run `tsc --noEmit` in `backend/`, `vue-tsc --noEmit` in `frontend/`, and `tsc --noEmit` in `frontend-react/` |
| `pnpm lint` | Run ESLint across `backend/`, `frontend/`, `frontend-react/`, and `scripts/` |
| `pnpm db:migrate` | Apply versioned Drizzle SQL migrations in `backend/drizzle/` |
| `pnpm db:seed` | Run idempotent seed and PostgreSQL `setval` sequence sync |
| `pnpm test:backend` | Run backend Vitest integration suite against real PG `5433` and Redis `6379` |
| `pnpm test:react` | Run `frontend-react/` Vitest unit tests |
| `pnpm test:e2e` | Run Vue Playwright E2E tests (requires backend running on `127.0.0.1:3000`) |
| `pnpm test:e2e:react` | Run React Playwright E2E tests (requires backend running on `127.0.0.1:3000`) |
| `pnpm build` | Build `backend/`, `frontend/`, and `frontend-react/` |
| `pnpm verify` | Run `check:repo`, `typecheck`, `lint`, `test:backend`, and `build` |

## Cross-stack non-negotiable rules

1. **Multi-tenant and platform isolation.** Tables with `tenantColumns` filter through `tenantWhere()`. Join tables with `tenantId` and no `deleted` column (`sys_user_role`, `sys_user_post`, `sys_role_menu`) filter explicitly by `eq(table.tenantId, tenantId)`. Platform tables with `baseColumns` filter through `notDeletedWhere()`, and platform-only endpoints guard with `requirePlatformAdmin()`.
2. **Versioned database migrations only.** Never use `pnpm --dir backend db:push` to deliver schema changes. Edit `schema.ts`, run `pnpm --dir backend db:generate`, review SQL under `backend/drizzle/`, and apply with `pnpm db:migrate`.
3. **Single registries stay in sync.** Keep `backend/src/framework/database/schema.ts`, `backend/src/framework/module-loader.ts`, `backend/src/framework/database/seed.ts` (`seededTables` and `SEED_MENUS` views), and `backend/src/framework/security/constants.ts` (`redisKeys`) synchronized; `pnpm check:repo` enforces them.
4. **Invalidate Redis caches on mutation.** Changing users, roles, menus, tenants, tenant packages, or dicts must clear the matching `ruoyi:*` keys listed in `docs/architecture.md`.
5. **Typed envelope and OpenAPI client.** Backend routes declare `okSchema` or `pageSchema` responses and format timestamps with `toIso()`. Business errors throw `BizError`. Frontend JSON calls use Orval generated functions re-exported from `frontend/src/api/index.ts` or `frontend-react/src/api/index.ts` with `unwrapApi()` (use `uploadMultipart`/`downloadBlob` from `src/utils/request.ts` only for binary/multipart transfer).
6. **Verify before reporting done.** Run `pnpm check:repo` and the scope-matched checks in `.agents/skills/verify-change/SKILL.md`.
7. **Git commit convention.** Follow [gitmoji](https://gitmoji.dev/) with the format `<emoji> <type>(<功能或模块>)：<中文说明>` (for example, `✨ feat(系统管理)：新增租户套餐菜单校验`). Common mappings: `✨ feat` (new feature), `🐛 fix` (bug fix), `🔒️ fix` (security hardening), `♻️ refactor` (refactor), `📝 docs` (documentation), `🔧 chore` (config/build/deploy), `✅ test` (tests), `⚡️ perf` (performance).

## Scoped rules

- Read `backend/AGENTS.md` before editing `backend/`.
- Read `frontend/AGENTS.md` before editing `frontend/`.
- Read `frontend-react/AGENTS.md` before editing `frontend-react/`.

## On-demand workflow skills

Load only the skill that matches your task.

| Task | Skill path |
| --- | --- |
| Add a new full-stack CRUD module or resource | `.agents/skills/add-crud-module/SKILL.md` |
| Change Drizzle schema, SQL migrations, or seed data | `.agents/skills/db-migration-and-seed/SKILL.md` |
| Run scoped verification and troubleshoot local env | `.agents/skills/verify-change/SKILL.md` |
| Review a diff or PR for security and contract regressions | `.agents/skills/review-pr/SKILL.md` |
