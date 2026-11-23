import * as Sentry from '@sentry/nextjs';
import { logError } from '@/lib/log';
import { buildMonitoringOptions } from '@/lib/monitoring/options';

/**
 * Starts the server-side error tracker (`error-monitoring`). Called once from
 * `registerNode`, after `parseEnv` validated the tier, and never from the Edge
 * runtime. Returns whether it started now.
 *
 * Switched off, on top of `buildMonitoringOptions` (everything `dataCollection`
 * may gather is already off and `scrub.ts` backs it up on every event):
 * - `Console`, `Http`, `NodeFetch`: breadcrumbs carrying logged text and the
 *   URLs of outbound calls (payment and mail providers take tokens in them),
 *   and, for the last two, trace headers added to calls to third parties.
 * - `LocalVariablesAsync`: attaches local variable values to stack frames.
 * - `ProcessSession`: session (release-health) envelopes, not errors.
 * - `sendClientReports`: a counter envelope that is not an error either.
 * - `includeServerName`: the container hostname the SDK adds to every event.
 * Tracing is not enabled, so no `Postgres`/`Redis` span integrations exist and
 * no transaction or span is produced. `RequestData` stays on: with
 * `dataCollection` off it adds the method and the path without query.
 */
const DISABLED_INTEGRATIONS = ['Console', 'Http', 'NodeFetch', 'LocalVariablesAsync', 'LocalVariables', 'ProcessSession'];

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
      beforeSend: options.beforeSend,
      beforeBreadcrumb: options.beforeBreadcrumb,
      sendClientReports: false,
      includeServerName: false,
      integrations: (defaults) => defaults.filter((integration) => !DISABLED_INTEGRATIONS.includes(integration.name)),
      ...overrides,
    });
  } catch (error) {
    // The message of an SDK failure can quote the DSN, so only the class is logged.
    const name = error instanceof Error ? error.name : 'Error';
    logError('error-monitoring', `O monitoramento de erros não iniciou (${name}); o servidor segue sem ele.`);
    return false;
  }
  return Sentry.getClient() !== undefined;
}
