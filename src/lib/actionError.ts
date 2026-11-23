import { logServerError, toClientError } from './errors';
import { reportError } from './monitoring/reportError';

/**
 * A Server Action's failure, in the same terms `apiHandler` would answer it:
 * the user-facing message and `code` only. Server-side failures and untyped
 * throws are logged with `context` (the action's name) and reach the caller
 * as generic copy (`user-safe-error-messages` D3).
 */
export function toActionError(error: unknown, context: string): { error: string; code: string } {
  const { body, isServerSide } = toClientError(error);
  if (isServerSide) {
    logServerError('Action Error', context, error);
    reportError(error, { surface: 'action', where: context });
  }
  return { error: body.error, code: body.code };
}
