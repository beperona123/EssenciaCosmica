import { NextRequest, NextResponse } from 'next/server';
import { logServerError, toClientError } from './errors';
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
      }
      const res = NextResponse.json(body, { status });
      if (shouldNeverCache) {
        setNeverCacheHeaders(res);
      }
      return res;
    }
  };
}
