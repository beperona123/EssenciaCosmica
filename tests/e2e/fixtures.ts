import { test as base } from '@playwright/test';

// Extend base test to include custom context options with unique IP per test context
export const test = base.extend({
  context: async ({ browser }, use, workerInfo) => {
    // Generate a unique client IP for each test run to guarantee total rate limit isolation
    const uniqueIp = `127.${workerInfo.workerIndex + 1}.${Math.floor(Math.random() * 200) + 1}.${Date.now() % 250 + 1}`;
    const context = await browser.newContext({
      extraHTTPHeaders: {
        'x-forwarded-for': uniqueIp
      }
    });
    // Playwright's own fixture-provision callback, not React's `use()` hook —
    // this file has no React in it; the rule matches on the name alone.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(context);
    await context.close();
  }
});

export { expect } from '@playwright/test';
