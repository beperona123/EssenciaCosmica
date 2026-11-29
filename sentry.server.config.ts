import * as Sentry from '@sentry/nextjs';
import { logError } from '@/lib/log';
import { buildMonitoringOptions } from '@/lib/monitoring/options';
import { isReportable } from '@/lib/monitoring/reportError';
import { buildTracingOptions, scrubSpanLifecycle } from '@/lib/monitoring/tracing';

/**
 * Starts the server-side error tracker (`error-monitoring`). Called once from
 * `registerNode`, after `parseEnv` validated the tier, and never from the Edge
 * runtime. Returns whether it started now.
 *
 * Collection, on top of `buildMonitoringOptions` (everything `dataCollection`
 * may gather is already off and `scrub.ts` backs it up on every event):
 * - Integrations are an allow-list, not a deny-list: a default the SDK adds in
 *   a later version stays off until someone lists it here. Left out today:
 *   - `Console`, `Http`, `NodeFetch`: breadcrumbs with logged text and the URLs
 *     of outbound calls (payment and mail providers take tokens in them), and
 *     trace headers added to calls to third parties.
 *   - `LocalVariablesAsync`, `LocalVariables`: attach local variable values to frames.
 *   - `ProcessSession`: session (release-health) envelopes, not errors.
 *   - Every tracing integration (`Postgres`, `Redis`, ...): spans and
 *     transactions; they would appear because `tracesSampler` is set.
 *     (`SpanStreaming` is added by the SDK itself; with the sampler at 0 it has nothing to send.)
 * - `sendClientReports: false`: a counter envelope that is not an error either.
 * - `includeServerName: false`: the container hostname the SDK adds to every event.
 * - `RequestData` stays on: with `dataCollection` off it adds the method and
 *   the URL; `scrub.ts` then cuts the query and keeps only allow-listed headers.
 *
 * Fail closed against what the SDK reads from the environment by itself
 * (`SENTRY_TRACES_SAMPLE_RATE`, `SENTRY_SPOTLIGHT`, `SENTRY_DEBUG`): none of
 * them may widen what leaves. `spotlight` and `debug` are set to false (an
 * explicit option beats the variable). `buildTracingOptions(options.environment)`
 * returns `tracesSampler: () => 0` outside `production` and samples up to 20%
 * of root spans in `production` (skipping `/monitoring` and `/api/health*`),
 * with `ignoreSpans` for non-root spans and `beforeSendSpan` attribute scrubbing.
 * `serveTunnelIntegration({ path: '/monitoring' })` handles Decision 3 tunneling.
 *
 * Two rules run in `beforeSend`, so no path can skip them: an error that
 * `reportError` would not report (4xx business failure, Next control flow) is
 * dropped even when the SDK's own `OnUncaughtException`/`OnUnhandledRejection`
 * captured it, and everything else is scrubbed. `OnUnhandledRejection` runs in
 * mode `none`: its default prints the raw stack to the console, outside our
 * redacting logger, and Next's own listeners already log the rejection.
 * `OnUncaughtException` never exits the process while another `uncaughtException`
 * listener exists (Next's router-server registers one), see `exitEvenIfOtherHandlersAreRegistered`.
 */
const KEPT_INTEGRATIONS = [
  'AwsLambdaWeb',
  'ChildProcess',
  'Context',
  'ContextLines',
  'ConversationId',
  'Dedupe',
  'EventFilters',
  'Express',
  'Fastify',
  'FunctionToString',
  'Hapi',
  'Hono',
  'Koa',
  'LinkedErrors',
  'Modules',
  'NextjsUseCache',
  'Nitro',
  'NodeSystemError',
  'OnUncaughtException',
  'RequestData',
  'WorkerThreads',
];

type Init = NonNullable<Parameters<typeof Sentry.init>[0]>;

export function initServerMonitoring(
  source: Record<string, string | undefined> = process.env,
  overrides: Pick<Init, 'transport'> = {},
): boolean {
  const options = buildMonitoringOptions(source);
  if (!options.enabled) return false;
  if (Sentry.getClient() !== undefined) return false;

  try {
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      dataCollection: options.dataCollection,
      beforeSend: (event, hint) =>
        hint.originalException !== undefined && !isReportable(hint.originalException) ? null : options.beforeSend(event),
      beforeBreadcrumb: options.beforeBreadcrumb,
      sendClientReports: false,
      includeServerName: false,
      integrations: (defaults) => [
        ...defaults.filter((integration) => KEPT_INTEGRATIONS.includes(integration.name)),
        Sentry.onUnhandledRejectionIntegration({ mode: 'none' }),
        Sentry.serveTunnelIntegration({ path: '/monitoring' }),
      ],
      ...buildTracingOptions(options.environment),
      spotlight: false,
      debug: false,
      ...overrides,
    });
    scrubSpanLifecycle(Sentry.getClient(), Sentry.spanToJSON);
  } catch (error) {
    // The message of an SDK failure can quote the DSN, so only the class is logged.
    const name = error instanceof Error ? error.name : 'Error';
    logError('error-monitoring', `O monitoramento de erros não iniciou (${name}); o servidor segue sem ele.`);
    return false;
  }
  return Sentry.getClient() !== undefined;
}
