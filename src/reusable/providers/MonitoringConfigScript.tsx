import { connection } from 'next/server';
import { buildMonitoringOptions } from '@/lib/monitoring/options';

/**
 * Inlines runtime monitoring config (`enabled`, `tier`, `dsn`, `tunnelPath`) into
 * `window.__MONITORING_CONFIG__` at request time so `instrumentation-client.ts`
 * avoids a round-trip to `/api/monitoring/config`, while keeping build artifacts
 * tier-agnostic.
 */
export async function MonitoringConfigScript() {
  await connection();
  const options = buildMonitoringOptions(process.env);
  const config = options.enabled
    ? {
        enabled: true,
        tier: options.environment ?? null,
        dsn: options.dsn ?? null,
        tunnelPath: '/monitoring',
      }
    : {
        enabled: false,
        tier: null,
        dsn: null,
        tunnelPath: null,
      };

  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `window.__MONITORING_CONFIG__=${JSON.stringify(config)};`,
      }}
    />
  );
}
