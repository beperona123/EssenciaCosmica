/**
 * Idempotent data step: normalizes User.authProvider values to uppercase
 * (trim + uppercase).
 *
 *   npm run auth-providers:normalize
 *
 * Runs:
 *   UPDATE "User"
 *   SET "authProvider" = UPPER(TRIM("authProvider"))
 *   WHERE "authProvider" <> UPPER(TRIM("authProvider"))
 *
 * Safe to run multiple times: subsequent runs update 0 rows.
 */
import 'dotenv/config';
import { db } from '../src/prisma/db';

export async function normalizeAuthProviders(): Promise<number> {
  const result = await db.runtime().execute(
    db.raw.sql`UPDATE "User" SET "authProvider" = UPPER(TRIM("authProvider")) WHERE "authProvider" <> UPPER(TRIM("authProvider"))`
      .affectedCount()
      .build(),
  );
  return typeof (result as { affectedRows?: number })?.affectedRows === 'number'
    ? (result as { affectedRows: number }).affectedRows
    : 0;
}

async function main() {
  try {
    const updated = await normalizeAuthProviders();
    console.log(`Normalized ${updated} User authProvider row(s) to uppercase.`);
  } finally {
    await db.close();
  }
}

if (process.argv[1]?.endsWith('normalize-auth-providers.ts')) {
  main().catch((err) => {
    console.error('\nNormalization failed:', err);
    process.exitCode = 1;
  });
}
