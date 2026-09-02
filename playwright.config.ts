import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

// Load test env for the runner and every worker (seeding needs DATABASE_URL etc.),
// so `npx playwright test` works without an external `dotenv -e .env.test` wrapper.
dotenv.config({ path: fileURLToPath(new URL('.env.test', import.meta.url)), override: true });

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.(spec|e2e)\.ts/,
  timeout: 120 * 1000,
  expect: {
    timeout: 15000
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 3,
  reporter: process.env.CI ? 'html' : [['list'], ['html', { open: 'never' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'on',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'dotenv -e .env.test -- npm run build -- --webpack && PORT=3001 dotenv -e .env.test -- npm start',
    url: 'http://localhost:3001',
    reuseExistingServer: false,
    timeout: 180000,
  },
});
