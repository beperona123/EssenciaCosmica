import { redis } from '../../src/lib/redis';

async function globalTeardown() {
  console.log('Running global teardown for E2E tests...');
  
  // Clean DB
  const { prisma } = require('../../src/lib/prisma');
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
