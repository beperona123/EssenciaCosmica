import type * as SentryNamespace from '@sentry/nextjs';
import { onAfterLoad } from '@/lib/afterLoad';
import {
  BROWSER_CHECK_REQUEST_EVENT,
  BROWSER_CHECK_RESULT_EVENT,
  type BrowserCheckRequestDetail,
  type BrowserCheckResultDetail,
} from '@/lib/browserCheck';

let loadedSentry: typeof SentryNamespace | null = null;
let sentryLoadPromise: Promise<typeof SentryNamespace> | null = null;

async function loadSentry(): Promise<typeof SentryNamespace> {
  if (loadedSentry !== null) return loadedSentry;
  sentryLoadPromise ??= import('@sentry/nextjs')
    .then((mod) => {
      loadedSentry = mod;
      return mod;
    })
    .catch((err: unknown) => {
      sentryLoadPromise = null;
      throw err;
    });
  return sentryLoadPromise;
}

/** Most errors kept before the SDK is ready; a crash loop must not grow the buffer without bound. */
const EARLY_ERROR_LIMIT = 20;

export interface EarlyErrorCapture {
  /** Hands every kept error to `capture`, once, and stops listening. */
  flush(capture: (error: unknown) => void): void;
  /** Drops what was kept and stops listening (monitoring is off). */
  stop(): void;
}

/**
 * The SDK loads only after the page load, so uncaught errors and rejections from hydration and the
 * first seconds are kept here and sent right after `Sentry.init` (which installs its own handlers).
 */
export function startEarlyErrorCapture(target: EventTarget): EarlyErrorCapture {
  let kept: unknown[] = [];
  const keep = (error: unknown) => {
    if (kept.length < EARLY_ERROR_LIMIT) kept.push(error);
  };
  const onError = (event: Event) => keep((event as ErrorEvent).error ?? (event as ErrorEvent).message);
  const onRejection = (event: Event) => keep((event as PromiseRejectionEvent).reason);
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);

  const stop = () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
    kept = [];
  };
  return {
    flush(capture) {
      const errors = kept;
      stop();
      errors.forEach(capture);
    },
    stop,
  };
}

const isBrowserRuntime = typeof window !== 'undefined' && process.env.NODE_ENV !== 'test';
const earlyErrors: EarlyErrorCapture | null = isBrowserRuntime ? startEarlyErrorCapture(window) : null;
let monitoringStart: Promise<boolean> | null = null;

/** Starts monitoring once (deduplicated) and replays the errors kept before the SDK was ready. */
export function startClientMonitoring(capture: EarlyErrorCapture | null = earlyErrors): Promise<boolean> {
  monitoringStart ??= initClientMonitoring().then((started) => {
    if (started && loadedSentry) {
      const Sentry = loadedSentry;
      capture?.flush((error) => Sentry.captureException(error));
    } else {
      capture?.stop();
    }
    return started;
  });
  return monitoringStart;
}

export const onRouterTransitionStart = (
  ...args: Parameters<typeof SentryNamespace.captureRouterTransitionStart>
): void => {
  loadedSentry?.captureRouterTransitionStart(...args);
};

type RuntimeMonitoringConfig = {
  enabled?: boolean;
  tier?: string | null;
  dsn?: string | null;
  tunnelPath?: string | null;
};

declare global {
  interface Window {
    __MONITORING_CONFIG__?: RuntimeMonitoringConfig;
  }
}

/**
 * Bootstraps browser error reporting from the request-inlined `window.__MONITORING_CONFIG__`
 * (falling back to `/api/monitoring/config` when absent) so build artifacts stay tier-agnostic
 * and dev/test never initialize, download the SDK, or make a config request.
 */
export async function initClientMonitoring(): Promise<boolean> {
  if (loadedSentry?.getClient() !== undefined) return false;

  try {
    let config = typeof window !== 'undefined' ? window.__MONITORING_CONFIG__ : undefined;
    if (config === undefined) {
      const res = await fetch('/api/monitoring/config', { cache: 'no-store' });
      if (!res.ok) return false;
      config = (await res.json()) as RuntimeMonitoringConfig;
    }

    if (!config.enabled) return false;
    // perf-home-startup-js: the options and tracing (with the redaction route list) load only here, not
    // in the first-load bundle.
    const [{ buildMonitoringOptions }, { buildTracingOptions, scrubSpanLifecycle }] = await Promise.all([
      import('@/lib/monitoring/options'),
      import('@/lib/monitoring/tracing'),
    ]);
    const options = buildMonitoringOptions({
      APP_ENV: config.tier ?? undefined,
      SENTRY_DSN: config.dsn ?? undefined,
    });
    if (!options.enabled || !options.dsn) return false;

    const Sentry = await loadSentry();
    if (Sentry.getClient() !== undefined) return false;

    const tracing = buildTracingOptions(options.environment);
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      tunnel: config.tunnelPath || '/monitoring',
      dataCollection: options.dataCollection,
      beforeSend: options.beforeSend,
      beforeBreadcrumb: options.beforeBreadcrumb,
      sendClientReports: false,
      tracesSampler: tracing.tracesSampler,
      ignoreSpans: tracing.ignoreSpans,
      beforeSendSpan: tracing.beforeSendSpan,
    });
    scrubSpanLifecycle(Sentry.getClient(), Sentry.spanToJSON);
    return true;
  } catch {
    return false;
  }
}

/**
 * Answers the admin monitoring page's browser check (it cannot import the SDK itself): captures one
 * tagged exception and replies with the request id it was asked under. Returns the disposer.
 */
export function registerBrowserCheckHandler(): () => void {
  let disposed = false;
  const onRequest = (event: Event) => {
    const requestId = (event as CustomEvent<Partial<BrowserCheckRequestDetail> | null>).detail?.requestId;
    if (typeof requestId !== 'string' || requestId === '') return;
    void (async () => {
      let result: BrowserCheckResultDetail;
      try {
        // An init already under way (config fetch, SDK download) decides whether this check reports.
        if (monitoringStart) await monitoringStart;
        const Sentry = await loadSentry();
        if (disposed) return;
        const reported = Sentry.getClient() !== undefined;
        const eventId = Sentry.captureException(new Error('Sentry browser verification check'), {
          tags: { check: 'true', surface: 'admin-check' },
        });
        result = { requestId, reported, eventId: eventId ?? null, failed: false };
      } catch {
        if (disposed) return;
        result = { requestId, reported: false, eventId: null, failed: true };
      }
      window.dispatchEvent(new CustomEvent<BrowserCheckResultDetail>(BROWSER_CHECK_RESULT_EVENT, { detail: result }));
    })();
  };
  window.addEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
  return () => {
    disposed = true;
    window.removeEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
  };
}

if (isBrowserRuntime) {
  registerBrowserCheckHandler();
  onAfterLoad(() => {
    void startClientMonitoring();
  });
}
