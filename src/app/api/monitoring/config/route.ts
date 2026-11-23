import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { getClientIp } from '@/lib/getClientIp';
import { buildMonitoringOptions } from '@/lib/monitoring/options';
import { RateLimiter } from '@/lib/rateLimiter';

const TUNNEL_PATH = '/monitoring';

/**
 * Runtime monitoring bootstrap endpoint for the browser (`error-monitoring` Decision 1A).
 * Returns `{ enabled, tier, dsn, tunnelPath }` in staging and production only, with
 * `Cache-Control: private, no-store` so CDN caches never store environment config.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  await RateLimiter.check({
    prefix: 'monitoring_config',
    ip: getClientIp(req),
    ipLimit: 120,
    windowSeconds: 60,
  });

  const options = buildMonitoringOptions(process.env);
  const body = options.enabled
    ? {
        enabled: true,
        tier: options.environment ?? null,
        dsn: options.dsn ?? null,
        tunnelPath: TUNNEL_PATH,
      }
    : {
        enabled: false,
        tier: null,
        dsn: null,
        tunnelPath: null,
      };

  return NextResponse.json(body, {
    status: 200,
    headers: { 'Cache-Control': 'private, no-store' },
  });
});
