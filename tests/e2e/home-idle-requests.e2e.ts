import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';

test.describe('Home idle requests (fix-home-idle-requests)', () => {
  test('signed-out guest with empty cart makes 0 /api/* and 0 next-action requests on / after idle', async ({
    page,
  }) => {
    const apiRequests: string[] = [];
    const nextActionRequests: string[] = [];

    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith('/api/')) {
        apiRequests.push(`${req.method()} ${url.pathname}`);
      }
      if (req.method() === 'POST' && req.headers()['next-action']) {
        nextActionRequests.push(url.pathname);
      }
    });

    await page.goto('/');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    // Wait past onAfterLoad / requestIdleCallback / deferred banner & monitoring startup window.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const done = () => window.setTimeout(resolve, 1000);
          if ('requestIdleCallback' in window) {
            window.requestIdleCallback(done);
          } else {
            done();
          }
        }),
    );

    expect(apiRequests).toEqual([]);
    expect(nextActionRequests).toEqual([]);
  });

  test('window focus does not trigger /api/* requests when cart is empty', async ({ page }) => {
    const apiRequests: string[] = [];

    await page.goto('/');
    await expectHydrated(page.getByTestId('profile-menu-trigger'));

    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith('/api/')) {
        apiRequests.push(`${req.method()} ${url.pathname}`);
      }
    });

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.dispatchEvent(new Event('focus'));
          window.setTimeout(resolve, 500);
        }),
    );

    expect(apiRequests).toEqual([]);
  });
});
