// Contrato via window event entre a página admin de monitoramento e instrumentation-client.ts para manter @sentry/* fora do bundle client
export const BROWSER_CHECK_REQUEST_EVENT = 'monitoring:browser-check-request';
export const BROWSER_CHECK_RESULT_EVENT = 'monitoring:browser-check-result';

export interface BrowserCheckRequestDetail {
  requestId: string;
}

export interface BrowserCheckResultDetail {
  requestId: string;
  reported: boolean;
  eventId: string | null;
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
