import { Pool } from 'pg';

/**
 * Raw SQL for e2e fixtures — inserts/cleanup for tables and shapes the specs build
 * as strings. Same call shape as the old `prisma.$executeRawUnsafe(sql, ...params)`
 * (`$1`-style params), backed by a plain `pg` pool instead of the removed classic
 * Prisma client. Typed row access should use `db.orm` / `db.sql` from
 * `src/prisma/db` instead.
 *
 * The pool is created on first use, from `DATABASE_URL` as it is at that moment
 * (`.env.test`, loaded by `playwright.config.ts` / the global setup).
 */
let pool: Pool | undefined;

function getPool(): Pool {
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

/** Runs one statement; resolves to the number of affected rows. */
export async function executeRawUnsafe(sql: string, ...params: unknown[]): Promise<number> {
  const result = await getPool().query(sql, params);
  return result.rowCount ?? 0;
}

/** Closes the pool, if one was opened. */
export async function closeRawSql(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
