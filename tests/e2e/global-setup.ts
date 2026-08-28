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
  
  console.log('Database setup complete.');
}

export default globalSetup;
