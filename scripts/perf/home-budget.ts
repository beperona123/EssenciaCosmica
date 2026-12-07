/**
 * The pr:gate "Home performance budget" step (gate-home-perf-budget): production build of this
 * worktree into its own `.next-perf/` (never `.next` of `next dev`/qa:dev, never `.next-e2e`),
 * `next start` on a free port in its own process group, then `scripts/perf/lighthouse-bench.mjs`
 * on `/` (Lighthouse mobile, HOME_PERF_RUNS runs). Exits 1 when the median performance score is
 * below HOME_PERF_MIN_SCORE. Env comes from `.env.test` (the worktree's own DB and Redis).
 *
 *   npx tsx scripts/perf/home-budget.ts
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { HOME_PERF_RUNS, type HomePerfRunSample, judgeHomePerf } from '../lib/prGateHomePerf';

const DIST_DIR = '.next-perf';
const READY_TIMEOUT_MS = 120_000;

/**
 * The test tier refuses real providers; same mocks as playwright.config.ts's webServer (`next start`
 * also loads the developer's .env, whose S3_ENDPOINT the test tier rejects, so it is blanked).
 */
const TEST_TIER_MOCKS = {
  APP_ENV: 'test',
  S3_ENDPOINT: '',
  S3_MEDIA_BUCKET: 'essencia-media-test',
  MOCK_ABACATEPAY: '1',
  MOCK_SUPERFRETE: '1',
  MOCK_GOOGLE_AUTH: '1',
  MOCK_CEP_LOOKUP: '1',
  MOCK_DADOSJAH: '1',
  MOCK_S3: '1',
  FISCAL_DOCS_ENCRYPTION_KEYS: process.env.FISCAL_DOCS_ENCRYPTION_KEYS || 'v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitReady(url: string, exited: () => boolean): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline && !exited()) {
    // node:http, not fetch: undici's request makes this Next build answer 500 (headers.hasOwnProperty).
    const status = await new Promise<number>((resolve) => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', () => resolve(0)); // not listening yet
      req.setTimeout(10_000, () => req.destroy());
    });
    if (status > 0 && status < 500) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

async function main(): Promise<number> {
  const port = await freePort();
  const origin = `http://localhost:${port}`; // as the e2e webServer: 127.0.0.1 with -H answers 500
  // Without the `npm_*` config the gate's `npm exec` exports: inherited by the nested npx/next, it
  // made every request of this build answer 500 (`headers.hasOwnProperty is not a function`).
  // The bench's nested `npx lighthouse` needs the same cleanup: an inherited `npm_config_call`
  // (from the gate's `npm exec -c`) makes that npx refuse with EUSAGE.
  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(cleanEnv)) if (/^npm_/i.test(key)) delete cleanEnv[key];
  const env: NodeJS.ProcessEnv = { ...cleanEnv, ...TEST_TIER_MOCKS, NEXT_DIST_DIR: DIST_DIR, PORT: String(port) };
  // `-o`: `.env.test` overrides the inherited env (the devenv exports DATABASE_URL=mydb, which must
  // never win), the same wrapper as the test scripts and the e2e webServer.
  // `.env.test` must therefore not set NEXT_DIST_DIR, PORT or the mocks (today it sets none of them).
  const withTestEnv = ['dotenv', '-e', '.env.test', '-o', '--'];

  console.log(`[home-perf] building into ${DIST_DIR}/ (.env.test: DB and Redis of this worktree)`);
  const build = spawnSync('npx', [...withTestEnv, 'npm', 'run', 'build'], { env, stdio: 'inherit' });
  if (build.status !== 0) {
    console.error('[home-perf] build failed');
    return 1;
  }

  console.log(`[home-perf] next start on ${origin}`);
  const server = spawn('npx', [...withTestEnv, 'npx', 'next', 'start', '-p', String(port)], {
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
    detached: true,
  });
  const stop = (): void => {
    if (server.pid === undefined) return;
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  };
  process.on('SIGINT', () => (stop(), process.exit(130)));
  process.on('SIGTERM', () => (stop(), process.exit(143)));
  try {
    if (!(await waitReady(`${origin}/`, () => server.exitCode !== null))) {
      console.error(`[home-perf] server not ready on ${origin} (exit ${server.exitCode ?? 'none'}, timeout ${READY_TIMEOUT_MS / 1000}s)`);
      return 1;
    }
    const outDir = path.join(os.tmpdir(), 'pr-gate', `home-perf-${Date.now()}`);
    const bench = spawnSync(
      process.execPath,
      ['scripts/perf/lighthouse-bench.mjs', '--base', origin, '--label', 'gate-home', '--runs', String(HOME_PERF_RUNS), '--routes', '/', '--out', outDir],
      { env: cleanEnv, stdio: 'inherit' },
    );
    let scores: number[] = [];
    let samples: HomePerfRunSample[] = [];
    try {
      const summary = JSON.parse(readFileSync(path.join(outDir, 'summary.json'), 'utf8')) as {
        routes: Record<string, { scores?: number[]; runs?: HomePerfRunSample[] }>;
      };
      scores = summary.routes['/']?.scores ?? [];
      samples = summary.routes['/']?.runs ?? [];
    } catch {
      console.error(`[home-perf] no bench summary (bench exit ${bench.status})`);
    }
    rmSync(outDir, { recursive: true, force: true });
    const verdict = judgeHomePerf(scores, samples);
    console.log(`Home perf: ${verdict.counts}`);
    console.log(verdict.ok ? '[home-perf] within budget' : '[home-perf] BELOW BUDGET');
    return verdict.ok ? 0 : 1;
  } finally {
    stop();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
