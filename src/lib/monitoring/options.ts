import type { Breadcrumb, ErrorEvent, init } from '@sentry/nextjs';
import { APP_TIERS, type AppTier } from '../tiers';
import { scrubBreadcrumb, scrubEvent } from './scrub';

// Sentry 11 substituiu sendDefaultPii por dataCollection (com defaults permissivos) e não exporta o tipo pelo nome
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

// Apenas staging e production reportam erros; DSN em outros tiers é ignorado aqui e recusado em parseEnv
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
