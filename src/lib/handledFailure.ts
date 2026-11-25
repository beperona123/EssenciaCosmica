import { ApplicationError, logServerError } from './errors';
import { logWarnSafe } from './log';
import { isReportable, reportError } from './monitoring/reportError';

/**
 * Records a failure a caller turns into a result instead of rethrowing: one redacted server log entry
 * (`where` names the shipment or batch) and, for an unexpected failure, one report to the error tracker.
 * An expected typed 4xx is a warning without stack and is not reported. It never throws and never
 * awaits the network: logging must not change the result.
 */
export function recordHandledFailure(prefix: string, where: string, error: unknown): void {
  try {
    if (isReportable(error)) {
      try {
        logServerError(prefix, where, error);
      } catch {
        // Never throws; the report below must still go out.
        logWarnSafe(prefix, 'failed to write a handled failure');
      }
      reportError(error, { surface: 'service', where: `${prefix} ${where}` });
      return;
    }
    const code = error instanceof ApplicationError ? error.code : 'ERROR';
    const message = error instanceof Error ? error.message : String(error);
    logWarnSafe(prefix, `${where} ${code}: ${message}`);
  } catch {
    // The caller's result is the contract; a broken log must not change it.
  }
}
