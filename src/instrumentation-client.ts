import * as Sentry from '@sentry/nextjs';
import { buildMonitoringOptions } from '@/lib/monitoring/options';
import {
  BROWSER_CHECK_REQUEST_EVENT,
  BROWSER_CHECK_RESULT_EVENT,
  type BrowserCheckRequestDetail,
  type BrowserCheckResultDetail,
} from '@/lib/browserCheck';
import { buildTracingOptions, scrubSpanLifecycle } from '@/lib/monitoring/tracing';

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

type RuntimeMonitoringConfig = {
  enabled?: boolean;
  tier?: string | null;
  dsn?: string | null;
  tunnelPath?: string | null;
};

/**
 * Bootstraps browser error reporting from `/api/monitoring/config` (`error-monitoring` Decision 1A)
 * so build artifacts stay tier-agnostic and dev/test never initialize the SDK.
 */
export async function initClientMonitoring(): Promise<boolean> {
  if (Sentry.getClient() !== undefined) return false;

  try {
    const res = await fetch('/api/monitoring/config', { cache: 'no-store' });
    if (!res.ok) return false;

    const config = (await res.json()) as RuntimeMonitoringConfig;
    const options = buildMonitoringOptions({
      APP_ENV: config.tier ?? undefined,
      SENTRY_DSN: config.dsn ?? undefined,
    });
    if (!config.enabled || !options.enabled || !options.dsn) return false;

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
    scrubSpanLifecycle(Sentry.getClient());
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
  const onRequest = (event: Event) => {
    const requestId = (event as CustomEvent<Partial<BrowserCheckRequestDetail> | null>).detail?.requestId;
    if (typeof requestId !== 'string' || requestId === '') return;
    let result: BrowserCheckResultDetail;
    try {
      const reported = Sentry.getClient() !== undefined;
      const eventId = Sentry.captureException(new Error('Sentry browser verification check'), {
        tags: { check: 'true', surface: 'admin-check' },
      });
      result = { requestId, reported, eventId: eventId ?? null, failed: false };
    } catch {
      result = { requestId, reported: false, eventId: null, failed: true };
    }
    window.dispatchEvent(new CustomEvent<BrowserCheckResultDetail>(BROWSER_CHECK_RESULT_EVENT, { detail: result }));
  };
  window.addEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
  return () => window.removeEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
}

if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
  registerBrowserCheckHandler();
  void initClientMonitoring();
}
