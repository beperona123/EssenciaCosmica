import { NextRequest, NextResponse } from 'next/server';
import { ApplicationError } from './errors';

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
 * Wraps an API route handler to catch and format ApplicationErrors and unhandled exceptions.
 */
export function apiHandler(handler: RouteHandler): RouteHandler {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: NextRequest, context?: any) => {
    try {
      return await handler(req, context);
    } catch (error) {
      if (error instanceof ApplicationError) {
        return NextResponse.json(
          { error: error.message, code: error.code, details: error.details },
          { status: error.statusCode }
        );
      }
      
      // Log full unhandled errors to the server console for debugging
      console.error(`[API Error] ${req.method} ${req.url}:`, error);
      
      return NextResponse.json(
        { error: 'Erro interno no servidor.', code: 'INTERNAL_SERVER_ERROR' },
        { status: 500 }
      );
    }
  };
}
