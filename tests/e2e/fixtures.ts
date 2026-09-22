import { test as base } from '@playwright/test';

// CookieConsentBanner (fixed to the bottom of the viewport, same region as
// the footer and many form submit buttons) pops up ~1s after any first page
// load with no consent cookie set, and intercepts clicks underneath it. Every
// test using this shared fixture gets a pre-set "already consented" cookie so
// the banner never appears and can't intercept unrelated interactions — a
// test that specifically needs to exercise the consent flow itself
// (cookie-consent.e2e.ts) calls context.clearCookies() first to opt back out.
export const CONSENT_COOKIE = {
  name: 'essenciacosmica_consent',
  value: encodeURIComponent(
    JSON.stringify({ policyVersion: '1.0', categories: { analytics: false }, consentedAt: new Date().toISOString(), consentId: 'e2e-preconsented' }),
  ),
  domain: 'localhost',
  path: '/',
};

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
    await context.addCookies([CONSENT_COOKIE]);
    // Playwright's own fixture-provision callback, not React's `use()` hook —
    // this file has no React in it; the rule matches on the name alone.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(context);
    await context.close();
  }
});

export { expect } from '@playwright/test';
