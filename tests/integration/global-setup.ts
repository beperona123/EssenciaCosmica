import { execFileSync } from 'child_process';

/**
 * Applies this branch's contract to the test database before the suite, as the e2e
 * global setup does, so a contract change never needs a manual re-setup. The
 * confirm token is the database's own name: `testdb` in the main checkout,
 * `testdb_<worktree>` in a worktree (`npm run worktree:test-env`).
 */
export default function globalSetup(): void {
  // CI provisions a fresh database and applies the committed migrations itself.
  if (process.env.CI) return;
  const databaseName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  execFileSync(
    'npx',
    ['prisma', 'db', 'update', '--no-interactive', '--format', 'human', '--quiet', '--confirm', databaseName],
    { stdio: 'inherit' },
  );
}
