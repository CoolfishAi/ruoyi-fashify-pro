---
name: db-migration-and-seed
description: Safely evolve Drizzle PostgreSQL schemas, generate and apply versioned SQL migrations, and update idempotent seed data in ruoyi-fastify-pro.
---

# Database migration and seed

Use versioned migrations in `backend/drizzle/` for every schema change. Never ship schema edits with `pnpm --dir backend db:push`.

## 1. Edit Drizzle schemas

1. Update or create `backend/src/modules/<domain>/<module>/schema.ts`.
   - Use `tenantColumns` from `backend/src/framework/database/base-columns.ts` for tenant-owned tables.
   - Use `baseColumns` for platform-global tables.
2. Ensure the schema file is re-exported in `backend/src/framework/database/schema.ts`.
3. Note unique index behavior: full unique indexes remain occupied by soft-deleted rows (`deleted = true`). Add a partial index with `WHERE deleted = false` only if business rules allow recreating soft-deleted keys, and document the change in `docs/architecture.md`.

## 2. Generate and review SQL

1. Verify local PostgreSQL (`127.0.0.1:5433`) is running via `docker compose up -d --wait`.
2. Generate the migration:
   ```bash
   pnpm --dir backend db:generate
   ```
3. Inspect the new SQL file and journal entry under `backend/drizzle/`:
   - Confirm no accidental `DROP TABLE`, `DROP COLUMN`, or destructive type cast.
   - Confirm new non-null columns on existing tables provide a `DEFAULT` value so live databases migrate safely.
   - Keep `backend/drizzle/meta/_journal.json` committed alongside the `.sql` file.

## 3. Apply migration and update seed

1. Apply migrations through the same path used by CI and `deploy.sh`:
   ```bash
   pnpm db:migrate
   ```
2. If initial records or menus are needed, edit `backend/src/framework/database/seed.ts`:
   - Every insert must use `.onConflictDoNothing()`.
   - Every table inserted with an explicit `id` must be listed in `seededTables` at the bottom of `seed.ts` so PostgreSQL `setval` aligns the serial sequence.
3. Prove seed idempotency by running twice:
   ```bash
   pnpm db:seed
   pnpm db:seed
   ```

## 4. Verify invariants

1. Run `pnpm check:repo` to verify schema exports and `seededTables` coverage.
2. Run `pnpm --dir backend typecheck` and `pnpm test:backend`.
3. If the table list or unique constraints changed, update the 20-table matrix in `docs/architecture.md`.
