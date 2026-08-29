import { execSync } from 'child_process';
import dotenv from 'dotenv';
import { prisma } from '../../src/lib/prisma';

async function globalSetup() {
  dotenv.config({ path: '.env.test', override: true });

  console.log('Running global setup for E2E tests...');
  
  // Ensure the database schema is updated
  execSync('npx prisma db update --confirm testdb', {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL
    }
  });
  
  // Clean DB
  await prisma.session.deleteMany();
  await prisma.address.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();

  console.log('Database setup complete.');
}

export default globalSetup;
