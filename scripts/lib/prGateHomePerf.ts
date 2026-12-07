/**
 * Home performance budget (gate-home-perf-budget): the gate's last step runs
 * `scripts/perf/lighthouse-bench.mjs` against a production build of the home and is red when
 * the median Lighthouse mobile performance score falls below HOME_PERF_MIN_SCORE.
 */

/** Minimum median Lighthouse mobile performance score of the home (owner decision, 30/11). */
export const HOME_PERF_MIN_SCORE = 85;

/** Lighthouse runs per gate run; the verdict uses their median. */
export const HOME_PERF_RUNS = 5;

/** A median of fewer runs than a majority is noise, not a verdict. */
export const HOME_PERF_MIN_OK_RUNS = Math.floor(HOME_PERF_RUNS / 2) + 1;

/**
 * What reaches the home or the first load: the home route, the root layout and what it imports
 * (auth, consent, storefront, checkout features, every reusable provider/UI), the proxy, shared
 * client code and the server code the home renders (actions, product/config services, schemas),
 * styles, images, build config and the lockfile. `src/lib/**` is taken whole: which of its files
 * are imported client-side is not knowable from a path, so it errs on running the budget.
 */
const HOME_PATTERN =
  /^(?:src\/app\/\(customer\)\/.*|src\/app\/layout\.tsx|src\/app\/globals\.css|src\/features\/(?:home|discovery|auth|consent|storefront|checkout)\/.*|src\/reusable\/.*|src\/(?:hooks|store|lib|actions|schemas|config)\/.*|src\/services\/(?:products|config)\/.*|src\/app\/manifest\.ts|src\/instrumentation-client\.ts|src\/proxy\.ts|public\/images\/.*|next\.config\.ts|postcss\.config\.[cm]?[jt]s|package-lock\.json)$/;

const SPEC_PATTERN = /\.(?:spec|test)\.[jt]sx?$/;

/** True when the diff touches the home / first load. `package.json` counts only for dependency changes. */
export function homePerfAffected(paths: readonly string[], packageJsonDepsChanged: boolean): boolean {
  return paths.some(
    (filePath) => (filePath === 'package.json' ? packageJsonDepsChanged : HOME_PATTERN.test(filePath) && !SPEC_PATTERN.test(filePath)),
  );
}

export type HomePerfVerdict = { readonly ok: boolean; readonly median: number | null; readonly counts: string };

export type HomePerfRunSample = {
  readonly performance: number;
  readonly fcpMs?: number | null;
  readonly lcpMs?: number | null;
  readonly lcpElement?: string | null;
};

/**
 * React's Fizz reveal throttle is 300 ms; when the consent banner is LCP and lands more than
 * 300 ms after FCP, it means the banner was streamed/revealed late instead of painted in the static shell.
 */
export const CONSENT_BANNER_LCP_DELAY_MS = 300;

const CONSENT_BANNER_SELECTOR_PATTERN =
  /data-cookie-consent-banner|Aviso de cookies|body > div\.fixed > div\.flex-1 > p/i;

export function isLateConsentBannerLcp(sample: HomePerfRunSample): boolean {
  if (!sample.lcpElement || !CONSENT_BANNER_SELECTOR_PATTERN.test(sample.lcpElement)) return false;
  if (typeof sample.fcpMs !== 'number' || typeof sample.lcpMs !== 'number') return false;
  return sample.lcpMs - sample.fcpMs > CONSENT_BANNER_LCP_DELAY_MS;
}

/** Median of the runs' performance scores against the budget; the counts line feeds the summary. */
export function judgeHomePerf(
  scores: readonly number[],
  samples?: readonly HomePerfRunSample[],
): HomePerfVerdict {
  if (scores.length === 0) return { ok: false, median: null, counts: `no successful Lighthouse run (min ${HOME_PERF_MIN_SCORE})` };
  if (scores.length < HOME_PERF_MIN_OK_RUNS) {
    return { ok: false, median: null, counts: `only ${scores.length} of ${HOME_PERF_RUNS} runs succeeded (runs ${scores.join(', ')}); need ${HOME_PERF_MIN_OK_RUNS}` };
  }
  const sorted = [...scores].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const lcpElements = (samples ?? []).map((s) => s.lcpElement).filter((el): el is string => Boolean(el));
  const lcpSummary = lcpElements.length > 0 ? `; lcp: ${lcpElements[0]}` : '';
  const lateBanner = (samples ?? []).find((s) => isLateConsentBannerLcp(s));
  if (lateBanner) {
    const delayMs = Math.round((lateBanner.lcpMs ?? 0) - (lateBanner.fcpMs ?? 0));
    return {
      ok: false,
      median,
      counts: `median ${median} (runs ${scores.join(', ')}; min ${HOME_PERF_MIN_SCORE}${lcpSummary}; late consent banner LCP +${delayMs}ms after FCP)`,
    };
  }

  return {
    ok: median >= HOME_PERF_MIN_SCORE,
    median,
    counts: `median ${median} (runs ${scores.join(', ')}; min ${HOME_PERF_MIN_SCORE}${lcpSummary})`,
  };
}

/** The gate step (through the test-session gate: heavy slot and memory wait, e2e class): label in the summary and verdict.json (`--rerun-failed` keys on it), npm args. `exec -c` runs a shell with the system node and the local bins; `exec -- node` would fetch the registry package "node". */
export const HOME_PERF_STEP_LABEL = 'Home performance budget';
export const HOME_PERF_STEP_ARGS: readonly string[] = ['exec', '-c', 'node scripts/test-session-gate.mjs tsx scripts/perf/home-budget.ts'];
