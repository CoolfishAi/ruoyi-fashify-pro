## Why

<!-- State the user or engineering problem this change solves in 1-2 sentences. -->

## What changed

- 

## Scope

- Affected packages: `backend` / `frontend` / `docs` / `ci`
- Database migration included: Yes / No (`backend/drizzle/...`)

## Security and contract checklist

- [ ] Tenant-scoped queries use `tenantWhere()`; platform-table mutations guard with `requirePlatformAdmin()`
- [ ] Mutating users, roles, menus, tenants, tenant packages, or dicts invalidates the matching `ruoyi:*` Redis cache keys
- [ ] New/updated backend routes declare Zod schemas (`okSchema` / `pageSchema`) and serialize dates with `toIso()`
- [ ] Soft-deletable entity tables use `softDeleteValues()` (no accidental physical delete)
- [ ] No sensitive fields bypass `SENSITIVE_KEYS` redaction in `backend/src/framework/audit/operate-log-hook.ts`
- [ ] Frontend requests use single-generic `http.<method><T>` and dynamic permissions (`v-hasPermi` / `sys_menu`)

## Verification

- [ ] `pnpm check:repo`
- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm test:backend`
- [ ] `pnpm build`
- [ ] `pnpm test:e2e` (if UI or auth/routing changed)
