import { ConflictError, ValidationError } from '../../src/lib/errors';

/**
 * Pure helpers behind the per-worker integration isolation (test-integration-parallel-isolation).
 *
 * Every Jest worker of `npm run test:integration` gets its own Postgres database, cloned from the
 * worktree's test database (`<testdb>_w<N>`), and its own Redis key prefix (`w<N>:`) inside the
 * worktree's Redis index. The per-test cleanup then wipes only that worker's rows and keys.
 */

/** Upper bound on integration workers; also bounds which `_w<N>` names prune treats as live. */
export const MAX_INTEGRATION_WORKERS = 8;
/** Postgres truncates identifiers past 63 bytes. */
const MAX_IDENTIFIER_LENGTH = 63;
/** `testdb` (main checkout, CI) or `testdb_<worktree>`; never the owner's `mydb`. */
const TEST_DATABASE_NAME = /^testdb(?:_[a-z0-9_]+)?$/;

function assertWorkerId(workerId: number): void {
  if (!Number.isInteger(workerId) || workerId < 1 || workerId > MAX_INTEGRATION_WORKERS) {
    throw new ValidationError(`Worker de integration inválido: ${workerId} (esperado 1..${MAX_INTEGRATION_WORKERS}).`);
  }
}

/** Refuses any template that is not a test database: the worker clones are dropped and recreated. */
export function assertIntegrationBaseDatabase(name: string): void {
  if (!TEST_DATABASE_NAME.test(name)) {
    throw new ValidationError(`Recusado: "${name}" não é um banco de teste (esperado testdb ou testdb_<worktree>).`);
  }
}

/** `testdb_foo` + 2 → `testdb_foo_w2`, the base cut so the name stays within 63 bytes. */
export function workerDatabaseName(base: string, workerId: number): string {
  assertWorkerId(workerId);
  const suffix = `_w${workerId}`;
  return `${base.slice(0, MAX_IDENTIFIER_LENGTH - suffix.length)}${suffix}`;
}

/** The base `DATABASE_URL` pointed at the worker's database; host, credentials and query kept. */
export function workerDatabaseUrl(baseUrl: string, workerId: number): string {
  const url = new URL(baseUrl);
  url.pathname = `/${workerDatabaseName(decodeURIComponent(url.pathname.slice(1)), workerId)}`;
  return url.toString();
}

/** `JEST_WORKER_ID` as a number; 1 when unset (a run in band). */
export function integrationWorkerId(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.JEST_WORKER_ID;
  if (raw === undefined || raw === '') return 1;
  const id = Number(raw);
  assertWorkerId(id);
  return id;
}

/** The ioredis `keyPrefix` of a worker. */
export function redisKeyPrefix(workerId: number): string {
  assertWorkerId(workerId);
  return `w${workerId}:`;
}

/**
 * ioredis adds `keyPrefix` to command keys but not to KEYS/SCAN patterns or their results:
 * strip it before handing the keys back to the prefixed client.
 */
export function stripKeyPrefix(keys: readonly string[], prefix: string): string[] {
  return keys.map((key) => (key.startsWith(prefix) ? key.slice(prefix.length) : key));
}

/**
 * Test databases to drop: neither a live test database nor one of its worker clones.
 * `existing` are the `testdb_*` names on the server; `live` are the bases still referenced
 * (always include `testdb`, the main checkout's).
 */
export function orphanTestDatabases(existing: readonly string[], live: readonly string[]): string[] {
  const keep = new Set<string>();
  for (const base of live) {
    keep.add(base);
    for (let id = 1; id <= MAX_INTEGRATION_WORKERS; id++) keep.add(workerDatabaseName(base, id));
  }
  return existing.filter((name) => !keep.has(name));
}

/**
 * Drops and clones `<base>_w1..wN` from the test database, so a clone left by an interrupted run is
 * never reused stale. `query` runs one statement on the server's `postgres` database. No FORCE: a
 * clone another session is using fails loudly. Commits skip the WAL flush (test databases only).
 */
export async function recreateWorkerDatabases(
  query: (sql: string) => Promise<unknown>,
  base: string,
  workers: number,
): Promise<void> {
  assertIntegrationBaseDatabase(base);
  for (let id = 1; id <= workers; id++) {
    const name = workerDatabaseName(base, id);
    await query(`DROP DATABASE IF EXISTS "${name}"`);
    try {
      await query(`CREATE DATABASE "${name}" TEMPLATE "${base}"`);
    } catch (err) {
      // 55006 object_in_use: Postgres clones a template only while nobody is connected to it.
      if ((err as { code?: unknown }).code === '55006') {
        throw new ConflictError(
          `O banco ${base} está em uso (um servidor e2e deste worktree?); a integration clona ele para os workers. Pare a outra sessão e rode de novo.`,
          'INTEGRATION_TEMPLATE_IN_USE',
        );
      }
      throw err;
    }
    await query(`ALTER DATABASE "${name}" SET synchronous_commit = off`);
  }
}
