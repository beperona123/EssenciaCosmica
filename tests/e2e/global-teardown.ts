import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { closeRawSql, executeRawUnsafe } from './raw-sql';

async function globalTeardown() {
  console.log('Running global teardown for E2E tests...');
  
  // Clean DB. Clear Order rows (FK to User) before deleting users.
  await executeRawUnsafe('TRUNCATE TABLE "OrderItem", "Order" CASCADE;');
  await db.runtime().execute(db.sql.public.Session.delete().build());
  await db.runtime().execute(db.sql.public.Address.delete().build());
  await db.runtime().execute(db.sql.public.User.delete().build());
  await closeRawSql();
  await db.close();

  // Flush Redis
  await redis.flushdb();
  await redis.quit();

  console.log('Teardown complete.');
}

export default globalTeardown;
