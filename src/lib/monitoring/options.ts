import type { Breadcrumb, ErrorEvent, init } from '@sentry/nextjs';
import { APP_TIERS, type AppTier } from '../tiers';
import { scrubBreadcrumb, scrubEvent } from './scrub';

/**
 * The init options every runtime shares (`error-monitoring`): whether the SDK
 * is on, and everything it may collect. Pure — it reads the environment it is
 * handed and calls nothing from the SDK. Initialisation itself belongs to
 * `sentry-server-and-error-boundary`.
 *
 * Sentry 11 has no `sendDefaultPii`: what the SDK attaches on its own is
 * governed by `dataCollection`, whose defaults collect almost everything, so
 * each source is switched off here and `scrub.ts` backs it up on every event.
 * Tracing stays off (no `tracesSampleRate`/`tracesSampler`).
 */
/** What the SDK may collect on its own; Sentry 11 does not export the type by name. */
type DataCollection = NonNullable<Parameters<typeof init>[0]['dataCollection']>;

export type MonitoringOptions = {
  enabled: boolean;
  dsn: string | undefined;
  environment: AppTier | undefined;
  dataCollection: DataCollection;
  beforeSend: (event: ErrorEvent) => ErrorEvent | null;
  beforeBreadcrumb: (breadcrumb: Breadcrumb) => Breadcrumb | null;
};

function nothingCollected(): DataCollection {
  return {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
  };
}

/** Only these tiers report; a DSN anywhere else is ignored here (and refused at boot by `parseEnv`). */
const REPORTING_TIERS: readonly AppTier[] = ['staging', 'production'];

function tierOf(value: string | undefined): AppTier | undefined {
  return APP_TIERS.find((tier) => tier === value?.trim());
}

export function buildMonitoringOptions(
  source: Record<string, string | undefined> = process.env,
): MonitoringOptions {
  const tier = tierOf(source.APP_ENV);
  const dsn = source.SENTRY_DSN?.trim() || undefined;
  const reports = tier !== undefined && REPORTING_TIERS.includes(tier) && dsn !== undefined;

  return {
    enabled: reports,
    dsn: reports ? dsn : undefined,
    environment: tier,
    dataCollection: nothingCollected(),
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  };
}
