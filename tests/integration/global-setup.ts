import { execFileSync } from 'child_process';
import pg from 'pg';
import {
  MAX_INTEGRATION_WORKERS,
  assertIntegrationBaseDatabase,
  recreateWorkerDatabases,
} from '../../scripts/lib/integrationWorkers';

/**
 * Applies this branch's contract to the test database before the suite, as the e2e
 * global setup does, so a contract change never needs a manual re-setup. The
 * confirm token is the database's own name: `testdb` in the main checkout,
 * `testdb_<worktree>` in a worktree (`npm run worktree:test-env`).
 *
 * Then clones it into one database per Jest worker (`<testdb>_w1..wN`,
 * test-integration-parallel-isolation); `tests/integration/worker-env.ts` points each
 * worker at its clone.
 */
export default async function globalSetup(globalConfig: { maxWorkers: number }): Promise<void> {
  const baseUrl = new URL(process.env.DATABASE_URL!);
  const databaseName = decodeURIComponent(baseUrl.pathname.slice(1));
  assertIntegrationBaseDatabase(databaseName);

  // CI provisions a fresh database and applies the committed migrations itself.
  if (!process.env.CI) {
    execFileSync(
      'npx',
      ['prisma', 'db', 'update', '--no-interactive', '--format', 'human', '--quiet', '--confirm', databaseName],
      { stdio: 'inherit' },
    );
  }

  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const workers = Math.max(1, Math.min(globalConfig.maxWorkers, MAX_INTEGRATION_WORKERS));
    await recreateWorkerDatabases((sql) => admin.query(sql), databaseName, workers);
  } finally {
    await admin.end();
  }
}
