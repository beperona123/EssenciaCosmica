import { prisma, pool } from '@/lib/prisma';
import { redis } from '@/lib/redis';

jest.mock('jose', () => {
  return {
    SignJWT: class {
      setProtectedHeader() { return this; }
      setIssuedAt() { return this; }
      setExpirationTime() { return this; }
      setJti() { return this; }
      async sign() { return 'mocked-jwt-token'; }
    },
    jwtVerify: async () => ({ payload: { userId: '123', role: 'CUSTOMER' } }),
    decodeJwt: () => ({ jti: 'test-jti', exp: Math.floor(Date.now() / 1000) + 3600 })
  };
});

import { db } from '@/prisma/db';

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
