/**
 * Window-event contract between the admin monitoring page and `src/instrumentation-client.ts`
 * (`error-monitoring`): the page must not import the Sentry SDK (client components reach neither
 * `@sentry/*` nor `src/lib/monitoring`), so it asks the browser SDK's owner for the check.
 * This module is pure: no `@sentry/*` import, safe in any bundle.
 */
export const BROWSER_CHECK_REQUEST_EVENT = 'monitoring:browser-check-request';
export const BROWSER_CHECK_RESULT_EVENT = 'monitoring:browser-check-result';

export interface BrowserCheckRequestDetail {
  requestId: string;
}

export interface BrowserCheckResultDetail {
  requestId: string;
  reported: boolean;
  eventId: string | null;
  /** True when capturing threw; the page shows the failure toast. */
  failed: boolean;
}

export function isBrowserCheckResult(value: unknown): value is BrowserCheckResultDetail {
  if (typeof value !== 'object' || value === null) return false;
  const detail = value as Record<string, unknown>;
  return (
    typeof detail.requestId === 'string' &&
    typeof detail.reported === 'boolean' &&
    (detail.eventId === null || typeof detail.eventId === 'string') &&
    typeof detail.failed === 'boolean'
  );
}
