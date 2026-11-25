import { NextRequest, NextResponse } from 'next/server';
import { AuthenticationError, logServerError, toClientError } from './errors';
import { logWarn } from './log';
import { reportError } from './monitoring/reportError';
import { assertBodyWithinCap } from './requestBodyCap';
import { isNeverCacheApiRoute, setNeverCacheHeaders } from '@/lib/cache/never-cache-routes';

export type RouteHandler<C = { params: Promise<Record<string, string | string[]>> }> = (
  req: NextRequest,
  context?: C,
) => Promise<NextResponse> | NextResponse;

/**
 * The request's path, without its query string: cron and webhook routes take
 * their secret there, so it must never reach the log. Never throws — it runs
 * inside the error handler.
 */
function pathOf(req: NextRequest): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return '(unknown path)';
  }
}

/** Routes that take a secret from a caller we do not control: a refused call there must not be silent. */
const SECRET_GUARDED_PREFIXES = ['/api/webhooks/', '/api/cron/'];

/**
 * One warning for a 401 on a webhook or cron route (`fix-webhook-ignore-logging`): the method, the path
 * without its query, the status and the typed error's constant message. Nothing from the request (no header,
 * secret, signature or body) is read, and a failing log never changes the response.
 */
function logRefusedCall(req: NextRequest, pathname: string, error: AuthenticationError): void {
  if (!SECRET_GUARDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
  try {
    logWarn('API Refused', `${req.method} ${pathname} status=${error.statusCode} reason=${error.message}`);
  } catch {
    // The log is best-effort: the 401 below is the contract.
  }
}

/**
 * Wraps an API route handler to catch and format ApplicationErrors and unhandled exceptions.
 * Personal API responses (orders, cart, auth) explicitly carry `Cache-Control: private, no-store`.
 */
export function apiHandler<C = { params: Promise<Record<string, string | string[]>> }>(
  handler: (req: NextRequest, context: C) => Promise<NextResponse> | NextResponse,
): RouteHandler<C> {
  return async (req: NextRequest, context?: C) => {
    const pathname = pathOf(req);
    const shouldNeverCache = isNeverCacheApiRoute(pathname);
    try {
      // Before the route reads anything: an oversized JSON body never reaches `req.json()`.
      await assertBodyWithinCap(req);
      const res = await handler(req, context as C);
      if (shouldNeverCache && res) {
        setNeverCacheHeaders(res);
      }
      return res;
    } catch (error) {
      // Only the user-facing fields leave; a server-side failure's internal
      // message goes to the log (`user-safe-error-messages` D2).
      const { status, body, isServerSide } = toClientError(error);
      if (isServerSide) {
        const where = `${req.method} ${pathname}`;
        logServerError('API Error', where, error);
        reportError(error, { surface: 'api', where });
      } else if (error instanceof AuthenticationError) {
        logRefusedCall(req, pathname, error);
      }
      const res = NextResponse.json(body, { status });
      if (shouldNeverCache) {
        setNeverCacheHeaders(res);
      }
      return res;
    }
  };
}
