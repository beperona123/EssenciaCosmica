import crypto from 'crypto';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import { registerCustomer } from './buyer-fixtures';
import { expectHydrated } from './hydration';

const RUN = crypto.randomUUID().slice(0, 8);

test.describe('Home & storefront guest session hint (fix-home-guest-no-server-action)', () => {
  test('guest navigating 3 storefront pages makes 0 next-action POSTs', async ({ page }) => {
    const nextActionPosts: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.headers()['next-action']) {
        nextActionPosts.push(new URL(req.url()).pathname);
      }
    });

    await page.goto('/');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    await page.goto('/produtos');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    await page.goto('/termos');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    expect(nextActionPosts).toEqual([]);
  });

  test('signed-in visitor reads session once and shows signed-in state', async ({ page }) => {
    const email = `hint-signed-${RUN}@test.com`;
    await registerCustomer(page, email, `Clara ${RUN}`);

    let nextActionCount = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.headers()['next-action']) {
        nextActionCount += 1;
      }
    });

    await page.goto('/');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    await expect(page.getByTestId('profile-menu-trigger')).toHaveAttribute('aria-label', 'Clara', { timeout: 15000 });
    expect(nextActionCount).toBe(1);
  });

  test('stale hasSession=1 recovers in 1 lookup and clears hasSession', async ({ page }) => {
    await page.context().clearCookies();
    await page.context().addCookies([
      CONSENT_COOKIE,
      { name: 'hasSession', value: '1', domain: 'localhost', path: '/' },
    ]);

    let nextActionCount = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.headers()['next-action']) {
        nextActionCount += 1;
      }
    });

    await page.goto('/');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    await expect
      .poll(async () => (await page.context().cookies()).some((c) => c.name === 'hasSession'), { timeout: 15000 })
      .toBe(false);
    expect(nextActionCount).toBe(1);

    await page.goto('/produtos');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));
    expect(nextActionCount).toBe(1);
  });
});
