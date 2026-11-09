import { execFileSync } from 'child_process';
import dotenv from 'dotenv';
import { db } from '../../src/prisma/db';
import { closeRawSql, executeRawUnsafe } from './raw-sql';
import { setStoreLaunched, waitForStorefrontGate } from './store-launch';

async function globalSetup() {
  dotenv.config({ path: '.env.test', override: true });

  console.log('Running global setup for E2E tests...');
  
  // Ensure the database schema is updated. The confirm token is the database's own
  // name: `testdb` in the main checkout, `testdb_<slug>` in a worktree.
  const databaseName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  execFileSync('npx', ['prisma', 'db', 'update', '--confirm', databaseName], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL
    }
  });
  
  // Clean DB. Order rows (which reference User) can exist once dashboard/order
  // suites have run, so clear them before deleting users.
  await executeRawUnsafe('TRUNCATE TABLE "OrderItem", "Order" CASCADE;');
  await db.runtime().execute(db.sql.public.Session.delete().build());
  await db.runtime().execute(db.sql.public.Address.delete().build());
  await db.runtime().execute(db.sql.public.User.delete().build());

  // Specs run against a launched store (admin-launch.e2e.ts, which flips it,
  // runs alone after them). Wait for the server's cached gate to agree.
  const baseURL = `http://localhost:${process.env.E2E_PORT || '3001'}`;
  await setStoreLaunched(baseURL, true);
  await waitForStorefrontGate(baseURL, true);
  await closeRawSql();
  // Leave `db` open: global setup and teardown run in the same process and share this
  // client, and a closed one can't reconnect. global-teardown.ts closes it.

  console.log('Database setup complete.');
}

export default globalSetup;
