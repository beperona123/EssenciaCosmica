import { NextRequest, NextResponse } from 'next/server';
import { AuthenticationError, AuthorizationError, logServerError, toClientError, ValidationError } from './errors';
import { logWarnSafe } from './log';
import { createLogThrottle } from './logThrottle';
import { reportError } from './monitoring/reportError';
import { assertBodyWithinCap } from './requestBodyCap';
import { isNeverCacheApiRoute, setNeverCacheHeaders } from '@/lib/cache/never-cache-routes';

const INVALID_BODY_MESSAGE = 'Corpo da requisição inválido.';

/**
 * Matches `SyntaxError` across realms: `NextRequest.json()` runs in Node's
 * host/undici realm, whose `SyntaxError` fails `instanceof` inside Jest's VM.
 */
function isSyntaxError(error: unknown): boolean {
  if (error instanceof SyntaxError) return true;
  return (
    Object.prototype.toString.call(error) === '[object Error]' &&
    (error as { name?: unknown }).name === 'SyntaxError'
  );
}

/**
 * Wraps `req.json()` so a malformed JSON body throws `ValidationError` (400)
 * instead of an untyped `SyntaxError` (500). Application-code `SyntaxError`s
 * outside `req.json()` stay 500s, and routes that attach `.catch(...)` to
 * `req.json()` still intercept the rejection and keep their own handling.
 */
function withJsonBodyGuard(req: NextRequest): NextRequest {
  if (typeof req.json !== 'function') return req;
  return new Proxy(req, {
    get(target, prop) {
      if (prop === 'json') {
        return async () => {
          try {
            return await target.json();
          } catch (error) {
            if (isSyntaxError(error)) {
              throw new ValidationError(INVALID_BODY_MESSAGE);
            }
            throw error;
          }
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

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

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function expectedAppOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Refuses cross-origin and same-site-subdomain mutating API calls (`api-request-origin`, SEC-A15).
 * Requests without `Origin` or `Sec-Fetch-Site` (server-to-server) pass; webhook and cron routes are exempt.
 */
function assertAllowedOrigin(req: NextRequest, pathname: string): void {
  const method = req.method?.toUpperCase() ?? '';
  if (!MUTATING_METHODS.has(method)) return;
  if (SECRET_GUARDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;

  const origin = req.headers?.get?.('origin')?.trim() ?? '';
  const secFetchSite = req.headers?.get?.('sec-fetch-site')?.trim().toLowerCase() ?? '';
  if (!origin && !secFetchSite) return;

  if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') {
    throw new AuthorizationError('Origem da requisição recusada.', 'ORIGIN_REFUSED');
  }
  if (origin) {
    const allowed = expectedAppOrigin();
    if (!allowed || origin.toLowerCase() !== allowed) {
      throw new AuthorizationError('Origem da requisição recusada.', 'ORIGIN_REFUSED');
    }
  }
}

const REFUSED_CALL_WINDOW_MS = 60_000;
const REFUSED_CALL_MAX_KEYS = 100;

/**
 * At most one refused-call line per method, path and reason each minute, per process. Cron routes are exempt
 * from the origin lock (`src/proxy.ts`), so anyone can reach them and flood the log with 401s; the throttle,
 * not the edge, bounds that. Its key map is capped, so distinct paths cannot grow memory.
 */
const refusedCallThrottle = createLogThrottle({ windowMs: REFUSED_CALL_WINDOW_MS, maxKeys: REFUSED_CALL_MAX_KEYS });

/** Test-only: forgets the throttle's state so a spec does not depend on what ran before it. */
export function resetRefusedCallThrottleForTests(): void {
  refusedCallThrottle.reset();
}

/**
 * One warning for a 401 on a webhook or cron route (`fix-webhook-ignore-logging`): the method, the path
 * without its query, the status and the error's log-only reason (`logReason`, else its fixed `code`: never
 * its `message`, which could one day be interpolated). Nothing from the request (no header, secret, signature
 * or body) is read, repeats are throttled, and a failing log never changes the response.
 */
function logRefusedCall(req: NextRequest, pathname: string, error: AuthenticationError): void {
  if (!SECRET_GUARDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
  const reason = error.logReason ?? error.code;
  const verdict = refusedCallThrottle.admit(`${req.method} ${pathname} ${reason}`);
  if (!verdict.emit) return;
  const suppressed = verdict.suppressed > 0 ? ` suppressed=${verdict.suppressed}` : '';
  logWarnSafe('API Refused', `${req.method} ${pathname} status=${error.statusCode} reason=${reason}${suppressed}`);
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
      // Before the route reads anything: reject cross-origin mutating requests and oversized bodies.
      assertAllowedOrigin(req, pathname);
      await assertBodyWithinCap(req);
      const res = await handler(withJsonBodyGuard(req), context as C);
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
