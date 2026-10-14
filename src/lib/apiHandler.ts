import { NextRequest, NextResponse } from 'next/server';
import { logServerError, toClientError } from './errors';

// `context`'s shape varies per route (no params, `{ id }`, `{ id, mediaId }`, …)
// and Next.js's own generated per-route type check (`.next/types`) requires each
// route's exported handler to keep its own concrete, non-optional `context`
// shape — a generic here (even a permissive `unknown` default) makes that
// optional `| undefined` visible and breaks Next's generated check across every
// dynamic route. `any` is what lets each route's own more specific signature
// (e.g. `context?: { params: Promise<{ id: string }> }`) pass through untouched.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (req: NextRequest, context?: any) => Promise<NextResponse> | NextResponse;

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
 */
export function apiHandler(handler: RouteHandler): RouteHandler {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: NextRequest, context?: any) => {
    try {
      return await handler(req, context);
    } catch (error) {
      // Only the user-facing fields leave; a server-side failure's internal
      // message goes to the log (`user-safe-error-messages` D2).
      const { status, body, isServerSide } = toClientError(error);
      if (isServerSide) logServerError('API Error', `${req.method} ${pathOf(req)}`, error);
      return NextResponse.json(body, { status });
    }
  };
}
