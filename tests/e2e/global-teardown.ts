import { redis } from '../../src/lib/redis';
import { prisma } from '../../src/lib/prisma';

async function globalTeardown() {
  console.log('Running global teardown for E2E tests...');
  
  // Clean DB. Clear Order rows (FK to User) before deleting users.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "OrderItem", "Order" CASCADE;');
  await prisma.session.deleteMany();
  await prisma.address.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();

  // Flush Redis
  await redis.flushdb();
  await redis.quit();

  console.log('Teardown complete.');
}

export default globalTeardown;
