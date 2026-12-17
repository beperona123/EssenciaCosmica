/**
 * `predev` / `predev:remote` hook: refuses to start `next dev` when the database in
 * DATABASE_URL is not at the contract the code expects, and says which migrations are
 * missing and what to run. Without it, a stale `mydb` surfaces as a SqlQueryError on every
 * page from `src/proxy.ts` (docs/setup.md, 2026-11-10).
 *
 * Read-only: one SELECT on `prisma_contract.marker`. An unreachable database only warns.
 * Escape hatch: SKIP_DB_SCHEMA_CHECK=1.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { checkSchema, describeDatabase, formatSchemaCheck, readMigrationEdges, type SchemaCheck } from './lib/dbSchemaDrift';

const UNDEFINED_TABLE = '42P01';
const UNDEFINED_SCHEMA = '3F000';

async function readMarker(url: string): Promise<string | null> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    const result = await client.query<{ core_hash: string }>(
      `SELECT core_hash FROM prisma_contract.marker WHERE space = 'app'`,
    );
    return result.rows[0]?.core_hash ?? null;
  } catch (err: unknown) {
    const code = (err as { code?: string }).code;
    if (code === UNDEFINED_TABLE || code === UNDEFINED_SCHEMA) return null;
    throw err;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  if (process.env['SKIP_DB_SCHEMA_CHECK'] === '1') {
    console.warn('⚠ SKIP_DB_SCHEMA_CHECK=1: database schema check skipped.');
    return;
  }
  const root = process.cwd(); // npm runs scripts from the package root
  const url = process.env['DATABASE_URL'];
  const database = describeDatabase(url);
  const contract = JSON.parse(fs.readFileSync(path.join(root, 'src/prisma/contract.json'), 'utf8')) as {
    storage: { storageHash: string };
  };

  let check: SchemaCheck;
  if (!url) {
    check = { status: 'unreachable', reason: 'DATABASE_URL is not set' };
  } else {
    try {
      const marker = await readMarker(url);
      check = checkSchema({
        marker,
        expected: contract.storage.storageHash,
        edges: readMigrationEdges(path.join(root, 'migrations/app')),
      });
    } catch (err: unknown) {
      check = { status: 'unreachable', reason: err instanceof Error ? err.message : String(err) };
    }
  }

  const { exitCode, text } = formatSchemaCheck(check, database);
  (exitCode === 0 ? console.log : console.error)(text);
  process.exitCode = exitCode;
}

void main();
