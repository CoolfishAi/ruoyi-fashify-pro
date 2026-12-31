import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const DEFAULT_STATEMENT_TIMEOUT_MS = 30_000;

function resolveStatementTimeoutMs(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_STATEMENT_TIMEOUT_MS;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0) return DEFAULT_STATEMENT_TIMEOUT_MS;
  return parsed;
}

const statementTimeoutMs = resolveStatementTimeoutMs(process.env.DB_STATEMENT_TIMEOUT_MS);

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ...(statementTimeoutMs > 0 ? { statement_timeout: statementTimeoutMs } : {}),
});

export const db = drizzle(pool, { schema });
export type DbClient = typeof db;
