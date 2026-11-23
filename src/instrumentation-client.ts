import * as Sentry from '@sentry/nextjs';
import { buildMonitoringOptions } from '@/lib/monitoring/options';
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

if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
  void initClientMonitoring();
}
