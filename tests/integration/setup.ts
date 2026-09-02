import { prisma, pool } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';

// `jose` is redirected to tests/integration/__mocks__/jose.ts via the config's
// moduleNameMapper (a round-tripping test double).

beforeEach(async () => {
  // Cleans all tables for total isolation between tests
  const tables = ['Session', 'Address', 'OrderItem', 'Order', 'User', 'DiscountCode'];
  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE;`);
  }

  // Flush redis so OTP keys and Rate limits are reset
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
  await db.close();
  await redis.quit();
});
