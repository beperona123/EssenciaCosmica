import http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from './fixtures';
import { gotoUntilConverged, requestUntilConverged } from './cache-convergence';

/**
 * The live server re-reads Redis tag timestamps at most every 3 s
 * (`RedisTagCacheHandler`), so right after a direct DB write a page can still be served
 * from the pre-write cache, and a server-rendered page never changes without a new request.
 * These tests replay that window with a route that answers "stale" for the first N requests,
 * so the helpers are proven without depending on timing in the real server.
 */
function staleThenFresh(staleResponses: number, fresh: string) {
  let calls = 0;
  return {
    handler: async (route: import('@playwright/test').Route) => {
      calls += 1;
      const body = calls <= staleResponses ? '<main>produto antigo</main>' : fresh;
      await route.fulfill({ status: 200, contentType: 'text/html', body });
    },
    calls: () => calls,
  };
}

test.describe('Cache convergence helpers', () => {
  test('gotoUntilConverged reloads past a stale page until the assertion holds', async ({ page }) => {
    const stale = staleThenFresh(2, '<main>produto novo</main>');
    await page.route('**/__convergence__/page', stale.handler);

    await gotoUntilConverged(page, '/__convergence__/page', (opts) =>
      expect(page.getByText('produto novo')).toBeVisible(opts),
    );

    expect(stale.calls()).toBe(3);
  });

  test('gotoUntilConverged still fails when the page never converges', async ({ page }) => {
    const stale = staleThenFresh(Number.MAX_SAFE_INTEGER, '');
    await page.route('**/__convergence__/never', stale.handler);

    await expect(
      gotoUntilConverged(
        page,
        '/__convergence__/never',
        (opts) => expect(page.getByText('produto novo')).toBeVisible(opts),
        { timeout: 4_000 },
      ),
    ).rejects.toThrow();
  });

  test('requestUntilConverged repeats the request until the assertion holds', async ({ request }) => {
    // A local stub, so the test depends on no live route: stale twice, then fresh.
    let served = 0;
    const server = http.createServer((_req, res) => {
      served += 1;
      res.end(served <= 2 ? 'produto antigo' : 'produto novo');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      let attempts = 0;
      await requestUntilConverged(request, `http://127.0.0.1:${port}/`, async (response) => {
        attempts += 1;
        expect(await response.text()).toBe('produto novo');
      });
      expect(attempts).toBe(3);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
