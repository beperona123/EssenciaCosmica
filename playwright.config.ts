import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import { collectBuildInputs, e2eBuildFingerprint, planE2eWebServer } from './scripts/lib/e2eBuildCache';
import { e2eAppUrl } from './scripts/lib/e2eServerUrl';
import { headlessBrowserEnv } from './scripts/lib/headlessBrowserEnv';
import { playwrightRunPolicy } from './scripts/lib/retryPolicy';
import { E2E_GLOBAL_STATE_TEST_MATCH, E2E_TEST_DIR, E2E_TEST_IGNORE, E2E_TEST_MATCH } from './playwright.collection';

// Load test env for the runner and every worker (seeding needs DATABASE_URL etc.),
// so `npx playwright test` works without an external `dotenv -e .env.test` wrapper.
dotenv.config({ path: fileURLToPath(new URL('.env.test', import.meta.url)), override: true });

// Each worktree's `.env.test` sets its own E2E_PORT (`npm run worktree:test-env`), so
// concurrent e2e runs in different worktrees don't fight over one port. Main checkout
// and CI keep 3001.
const port = process.env.E2E_PORT || '3001';
// The fake R2-like media origin (tests/e2e/fake-media-origin.ts, openspec test-gate-image-delivery-smoke):
// the app's `MEDIA_ORIGIN_URL`, so `/media/*` is rewritten to a real origin in the test tier too. Its port is
// the app's plus 1000, which stays clear of the worktree E2E_PORT slots.
const mediaOriginPort = String(Number(port) + 1000);

// The webServer's own env (build and serve). AbacatePay stays mocked (no real network call,
// see AbacatePayService) with a short PIX TTL, so `pix-payment-expiry`'s auto-cancel e2e
// (tests/e2e/pix-expiry.e2e.ts) doesn't need a real sandbox account and doesn't have to
// wait out a real provider-default deadline. SuperFrete stays mocked too (see
// SuperFreteService) so checkout e2e specs (tests/e2e/orders.e2e.ts) can choose between
// multiple real-looking carrier services without a real sandbox account. Google's OAuth
// token/userinfo exchange stays mocked too (see the google/callback route) so e2e can drive
// its real profile-completeness redirect end-to-end without a real OAuth app — Playwright
// can't intercept that leg since it's a server-side fetch, not a browser request. Dados Jah
// (NF-e emission) and S3 (XML/DANFE storage) stay mocked too — see DadosJahService/S3Service
// — so `tests/e2e/nfe-emission.e2e.ts` can drive a full authorize → store → sign round trip
// without a real sandbox account or bucket. None of these are in `.env.test` itself so the
// Jest integration suite — which mocks each provider's HTTP boundary directly and asserts
// against it — is unaffected.
const webServerEnv = {
  // The test tier is the only one that allows the MOCK_* flags below
  // (`environment-tiers`); set here too so it never depends on .env.test.
  APP_ENV: 'test',
  // The server's own origin (a worktree's E2E_PORT differs from .env.test's 3001);
  // /api/auth/google redirects to the configured host, dropping the state.
  NEXT_PUBLIC_APP_URL: e2eAppUrl(port),
  CART_RESERVATION_TTL_SECONDS: '1800',
  // The whole suite shares one IP; the production reservation limits would throttle it (fix-cart-reservation-hoarding).
  CART_RESERVATION_NEW_CARTS_PER_HOUR: '100000',
  CART_RESERVATION_WRITES_PER_15_MIN: '100000',
  // Same reason for the order, quote and Pix limits: one account and one IP run many checkouts (fix-api-abuse-limits).
  ORDER_SUBMITS_PER_15_MIN: '100000',
  ORDER_QUOTES_PER_15_MIN: '100000',
  PIX_REQUESTS_PER_15_MIN: '100000',
  // `next start` also loads the developer's .env, which in the dev tier points
  // S3_ENDPOINT at the local S3 store; the test tier refuses it, so blank it (empty is kept).
  S3_ENDPOINT: '',
  MOCK_ABACATEPAY: '1',
  PIX_EXPIRES_IN_SECONDS: '5',
  MOCK_SUPERFRETE: '1',
  MOCK_GOOGLE_AUTH: '1',
  MOCK_CEP_LOOKUP: '1',
  MOCK_DADOSJAH: '1',
  MOCK_S3: '1',
  // Test-tier fiscal keyring when `.env.test` omits it so nfe-emission/manual-fulfilment e2e can encrypt/decrypt.
  FISCAL_DOCS_ENCRYPTION_KEYS: process.env.FISCAL_DOCS_ENCRYPTION_KEYS || 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  // The media bucket name the upload route requires; MOCK_S3 keeps it off the network.
  S3_MEDIA_BUCKET: 'essencia-media-test',
  // `/media/<sha>.<ext>` rewrites to this origin (src/proxy.ts) instead of being a no-op, so the image-delivery
  // smoke exercises the rewrite and its header sanitization on a real request. Read by the build too.
  MEDIA_ORIGIN_URL: `http://127.0.0.1:${mediaOriginPort}`,
  // Keeps this build/serve's `.next` output separate from `next dev`'s,
  // so the two can run concurrently in the same devcontainer without
  // clobbering each other's build cache.
  NEXT_DIST_DIR: '.next-e2e',
};

// CI's `checks` job builds `.next-e2e/` in an earlier step, then sets
// PLAYWRIGHT_SKIP_BUILD so the webServer only starts it. Locally the last build is reused
// when its fingerprint (build inputs, .env files, build env, Node) still matches
// (`scripts/lib/e2eBuildCache.ts`); E2E_FORCE_BUILD=1 always rebuilds.
//
// `--keepAliveTimeout`: Playwright's `request`/`page.request` pool keep-alive sockets with no idle
// timeout of their own, while Node closes an idle one after 6 s (5 s + 1 s buffer). When the server
// is busy at that deadline (CPU throttled by other sessions), it closes a socket a request already
// reached and the call fails with `read ECONNRESET` (fix-e2e-load-connection-resets). One hour
// outlives any e2e run, so the server never closes a pooled socket mid-run.
const E2E_KEEP_ALIVE_TIMEOUT_MS = 60 * 60 * 1000;
const startCommand = `PORT=${port} dotenv -e .env.test -- npm start -- --keepAliveTimeout ${E2E_KEEP_ALIVE_TIMEOUT_MS}`;
const webServerPlan = planWebServer();

function planWebServer() {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const distDir = path.join(root, webServerEnv.NEXT_DIST_DIR);
  const fingerprintFile = path.join(webServerEnv.NEXT_DIST_DIR, 'e2e-build-fingerprint');
  let current: string | null = null;
  try {
    const buildEnv = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.startsWith('NEXT_') || key === 'NODE_ENV'),
    );
    current = e2eBuildFingerprint({
      ...collectBuildInputs(root),
      env: { ...buildEnv, ...webServerEnv },
      nodeVersion: process.version,
    });
  } catch {
    current = null; // not a git checkout, git missing: build as before
  }
  let recorded: string | null = null;
  try {
    recorded = readFileSync(path.join(root, fingerprintFile), 'utf8').trim() || null;
  } catch {
    recorded = null;
  }
  return planE2eWebServer({
    skipBuild: Boolean(process.env.PLAYWRIGHT_SKIP_BUILD),
    forceBuild: Boolean(process.env.E2E_FORCE_BUILD),
    current,
    recorded,
    buildIdPresent: existsSync(path.join(distDir, 'BUILD_ID')),
    buildCommand: 'dotenv -e .env.test -- npm run build',
    startCommand,
    fingerprintFile,
  });
}

// Config is loaded by the runner and by every worker; only the runner reports the decision.
if (process.env.TEST_WORKER_INDEX === undefined && !process.env.PLAYWRIGHT_SKIP_BUILD) {
  console.log(`[e2e] ${webServerPlan.reused ? 'reusing the last build' : 'building'}: ${webServerPlan.reason}`);
}

const runPolicy = playwrightRunPolicy(process.env);

export default defineConfig({
  testDir: E2E_TEST_DIR,
  testMatch: E2E_TEST_MATCH,
  testIgnore: E2E_TEST_IGNORE,
  timeout: 120 * 1000,
  expect: {
    timeout: 15000
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry policy for local runs, the gate and CI (openspec test-gate-retry-policy): one retry in
  // the same run, a test green only on the retry is flaky (CI fails on it, the gate names it), and 2
  // workers unless PLAYWRIGHT_WORKERS says otherwise (DEVENVIRONMENT.md, WSL2 memory ceiling).
  retries: runPolicy.retries,
  failOnFlakyTests: runPolicy.failOnFlakyTests,
  workers: runPolicy.workers,
  reporter: process.env.CI ? 'html' : [['list'], ['html', { open: 'never' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: {
    baseURL: `http://localhost:${port}`,
    // Traces kept only for failed tests to bound memory and disk artifacts in CI and local runs.
    trace: 'retain-on-failure',
    // No DISPLAY for the browser: a dead X11 forward hangs headless Chromium's
    // compositor, so no frame is ever drawn (fix-chromium-dead-x11-display).
    launchOptions: { env: headlessBrowserEnv(process.env) },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [...E2E_TEST_IGNORE, ...E2E_GLOBAL_STATE_TEST_MATCH],
    },
    // Specs that write state every other spec reads (StoreConfig, ShippingRule, the launch flag;
    // E2E_GLOBAL_STATE_SPECS) run alone, one worker, after the parallel project: "serial" mode only
    // protects within one file. admin-launch un-launches the store, which sends every storefront
    // spec browsing from a fake x-forwarded-for to /em-breve; it leaves the store launched.
    {
      name: 'global-state',
      use: { ...devices['Desktop Chrome'] },
      testMatch: E2E_GLOBAL_STATE_TEST_MATCH,
      workers: 1,
      dependencies: ['chromium'],
    },
  ],
  webServer: [
    {
      command: webServerPlan.command,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: process.env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS ? Number(process.env.PLAYWRIGHT_WEBSERVER_TIMEOUT_MS) : 180000,
      // See `webServerEnv` above (mocked providers, test tier, separate dist dir).
      env: webServerEnv,
    },
    {
      command: 'npx tsx tests/e2e/fake-media-origin-server.ts',
      url: `http://127.0.0.1:${mediaOriginPort}/__health`,
      reuseExistingServer: false,
      timeout: 30000,
      env: { FAKE_MEDIA_ORIGIN_PORT: mediaOriginPort },
    },
  ],
});
