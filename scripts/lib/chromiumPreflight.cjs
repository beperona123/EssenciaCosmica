/**
 * Headless Chromium health preflight (openspec e2e-chromium-health-preflight). On 2026-11-13
 * Chromium in the devcontainer stopped firing `requestAnimationFrame`, and storefront e2e failed
 * as "element hidden" / animation timeouts that looked like app bugs. `test-session-gate.mjs` runs
 * this before a local Playwright run (after taking its slots) and aborts with a classifiable
 * `env_chromium_no_frames` line instead.
 *
 * CommonJS on purpose: its spec `require`s it (same reason as `mainBranchGuard.cjs`).
 */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS on purpose, see the header. */

const PREFIX = '[test-session-gate] env_chromium_no_frames:';
const LAUNCH_TIMEOUT_MS = 10_000;
const RAF_TIMEOUT_MS = 2_000;

async function defaultLaunchBrowser() {
  const { chromium } = require('playwright');
  return chromium.launch({ headless: true, timeout: LAUNCH_TIMEOUT_MS });
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Launches Playwright's default headless Chromium, loads a blank page, then checks one
 * `requestAnimationFrame` fires within `rafTimeoutMs`. Launch and rAF are separate phases so a
 * slow launch does not read as "no frames".
 */
async function runChromiumPreflight({ launchBrowser = defaultLaunchBrowser, rafTimeoutMs = RAF_TIMEOUT_MS } = {}) {
  let browser;
  try {
    browser = await launchBrowser();
  } catch (err) {
    return { ok: false, message: `${PREFIX} headless Chromium did not launch (${err instanceof Error ? err.message : String(err)})` };
  }
  try {
    const page = await browser.newPage();
    await page.setContent('<html><body>hello</body></html>');
    const fired = await withTimeout(
      page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true)))),
      rafTimeoutMs,
    );
    if (fired === true) return { ok: true, message: '' };
    return { ok: false, message: `${PREFIX} requestAnimationFrame did not fire within ${rafTimeoutMs}ms (restart the devcontainer; docs/setup.md 2026-11-13)` };
  } catch (err) {
    return { ok: false, message: `${PREFIX} probe page failed (${err instanceof Error ? err.message : String(err)})` };
  } finally {
    await withTimeout(browser.close().catch(() => {}), 5_000);
  }
}

module.exports = { runChromiumPreflight };
