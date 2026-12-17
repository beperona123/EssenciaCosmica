#!/usr/bin/env node
// Front-end loading benchmark: Lighthouse mobile (default profile = slow 4G, 150 ms RTT, 1.6 Mbps, CPU 4x),
// N runs per route, median per metric. Results land in perf-results/<date>-<label>/ so rounds can be compared
// with scripts/perf/compare.mjs.
//
// Usage: node scripts/perf/lighthouse-bench.mjs --base https://host --label prod-round0 [--runs 5]
//        [--routes /,/produtos,/produtos/desejo] [--lighthouse <path to lighthouse bin>] [--out <dir>]
// Uses CHROME_PATH, else Playwright's Chromium. DISPLAY is dropped: headless Chromium hangs with it (docs/setup.md).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => (cur.startsWith('--') ? [...acc, [cur.slice(2), all[i + 1]]] : acc), []),
);
const base = (args.base ?? '').replace(/\/+$/, '');
if (!base) throw new Error('--base is required');
const label = args.label ?? 'run';
const runs = Number(args.runs ?? 5);
if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
const routes = (args.routes ?? '/,/produtos,/produtos/desejo').split(',');
// Pinned Lighthouse through npx unless a local binary is given (keeps it out of package.json).
const [lhCmd, ...lhPrefix] = args.lighthouse ? [args.lighthouse] : ['npx', '-y', 'lighthouse@13.6.0'];
if (!process.env.CHROME_PATH) {
  try {
    const full = (await import('playwright-core')).chromium.executablePath();
    const shell = full.replace(
      /chromium(-\d+)\/chrome-linux64\/chrome$/,
      'chromium_headless_shell$1/chrome-headless-shell-linux64/chrome-headless-shell',
    );
    process.env.CHROME_PATH = existsSync(shell) ? shell : full;
  } catch {
    // Lighthouse then looks for a system Chrome itself.
  }
}
const outDir = args.out ?? join('perf-results', `${new Date().toISOString().slice(0, 10)}-${label}`);
mkdirSync(outDir, { recursive: true });

const env = { ...process.env };
delete env.DISPLAY;
delete env.WAYLAND_DISPLAY;

/** What we compare between rounds: lab metrics plus transfer bytes per resource type. */
function extract(lhr) {
  const a = lhr.audits;
  const bytes = {};
  for (const item of a['resource-summary']?.details?.items ?? []) bytes[item.resourceType] = item.transferSize;
  return {
    performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
    seo: Math.round((lhr.categories.seo?.score ?? 0) * 100),
    accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
    bestPractices: Math.round((lhr.categories['best-practices']?.score ?? 0) * 100),
    fcpMs: a['first-contentful-paint'].numericValue,
    lcpMs: a['largest-contentful-paint'].numericValue,
    tbtMs: a['total-blocking-time'].numericValue,
    cls: a['cumulative-layout-shift'].numericValue,
    speedIndexMs: a['speed-index'].numericValue,
    ttfbMs: a['server-response-time']?.numericValue ?? null,
    totalKB: Math.round((bytes.total ?? 0) / 1024),
    imageKB: Math.round((bytes.image ?? 0) / 1024),
    scriptKB: Math.round((bytes.script ?? 0) / 1024),
    fontKB: Math.round((bytes.font ?? 0) / 1024),
    stylesheetKB: Math.round((bytes.stylesheet ?? 0) / 1024),
    requests: (a['network-requests']?.details?.items ?? []).length,
    // Lighthouse 13 reports the LCP node in the breakdown insight; older versions in its own audit.
    lcpElement:
      a['lcp-breakdown-insight']?.details?.items?.find((i) => i.selector)?.selector ??
      a['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.selector ??
      null,
  };
}

const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number').sort((p, q) => p - q);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  // Even count (a run failed): average the two middle samples instead of leaning low.
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const summary = { base, label, runs, at: new Date().toISOString(), routes: {} };
for (const route of routes) {
  const samples = [];
  for (let i = 1; i <= runs; i++) {
    const file = join(outDir, `${route === '/' ? 'home' : route.replace(/\W+/g, '_').replace(/^_/, '')}-${i}.json`);
    const r = spawnSync(
      lhCmd,
      [...lhPrefix, `${base}${route}`, '--quiet', '--output=json', `--output-path=${file}`, '--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu',
        '--only-categories=performance,seo,accessibility,best-practices'],
      { env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000 },
    );
    if (r.status !== 0) {
      console.error(`FAIL ${route} run ${i}: ${String(r.stderr).slice(0, 300)}`);
      continue;
    }
    const lhr = JSON.parse(readFileSync(file, 'utf8'));
    if (lhr.categories.performance?.score == null) {
      console.error(`FAIL ${route} run ${i}: no performance score`);
      continue;
    }
    samples.push(extract(lhr));
    console.log(`${route} run ${i}/${runs} ok`);
  }
  const med = {};
  for (const key of Object.keys(samples[0] ?? {})) {
    med[key] = typeof samples[0][key] === 'number' ? median(samples.map((s) => s[key])) : samples[0][key];
  }
  summary.routes[route] = {
    ok: samples.length,
    scores: samples.map((s) => s.performance),
    runs: samples.map(({ performance, fcpMs, lcpMs, lcpElement }) => ({ performance, fcpMs, lcpMs, lcpElement })),
    median: med,
  };
}
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(`summary: ${join(outDir, 'summary.json')}`);
const empty = Object.entries(summary.routes).filter(([, r]) => r.ok === 0).map(([route]) => route);
if (empty.length) {
  console.error(`No successful run for: ${empty.join(', ')}. This round is not a benchmark.`);
  process.exit(1);
}
