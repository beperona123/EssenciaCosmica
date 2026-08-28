import { execSync } from 'child_process';
import dotenv from 'dotenv';

async function globalSetup() {
  dotenv.config({ path: '.env.test' });

  console.log('Running global setup for E2E tests...');
  
  // Ensure the database schema is pushed
  execSync('npx prisma db push --accept-data-loss', {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL
    }
  });
  
  // Clean DB
  const { prisma } = require('../../src/lib/prisma');
  await prisma.session.deleteMany();
  await prisma.address.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();

  console.log('Database setup complete.');
}

export default globalSetup;
