import { NextRequest, NextResponse } from 'next/server';
import { AuthenticationError, AuthorizationError, logServerError, toClientError, ValidationError } from './errors';
import { logWarnSafe } from './log';
import { createLogThrottle } from './logThrottle';
import { reportError } from './monitoring/reportError';
import { assertBodyWithinCap } from './requestBodyCap';
import { isNeverCacheApiRoute, setNeverCacheHeaders } from '@/lib/cache/never-cache-routes';

const INVALID_BODY_MESSAGE = 'Corpo da requisição inválido.';

// Detecta SyntaxError entre realms porque NextRequest.json() roda no realm undici/Node e falha instanceof na VM do Jest
function isSyntaxError(error: unknown): boolean {
  if (error instanceof SyntaxError) return true;
  return (
    Object.prototype.toString.call(error) === '[object Error]' &&
    (error as { name?: unknown }).name === 'SyntaxError'
  );
}

// Converte JSON malformado em ValidationError (400) sem mascarar SyntaxError fora de req.json() nem quebrar .catch() da rota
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

// Extrai apenas o pathname sem query string para não vazar segredos de cron/webhook nos logs
function pathOf(req: NextRequest): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return '(unknown path)';
  }
}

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

// Recusa mutações cross-origin/same-site; chamadas server-to-server sem Origin/Sec-Fetch-Site e cron/webhooks passam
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

// Limita logs de 401 em rotas públicas de cron/webhook (isentas do origin lock) para evitar flood de log e crescimento de memória
const refusedCallThrottle = createLogThrottle({ windowMs: REFUSED_CALL_WINDOW_MS, maxKeys: REFUSED_CALL_MAX_KEYS });

export function resetRefusedCallThrottleForTests(): void {
  refusedCallThrottle.reset();
}

// Registra 401 em webhooks/crons usando apenas logReason ou code fixo, sem ler headers, segredos ou body
function logRefusedCall(req: NextRequest, pathname: string, error: AuthenticationError): void {
  if (!SECRET_GUARDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
  const reason = error.logReason ?? error.code;
  const verdict = refusedCallThrottle.admit(`${req.method} ${pathname} ${reason}`);
  if (!verdict.emit) return;
  const suppressed = verdict.suppressed > 0 ? ` suppressed=${verdict.suppressed}` : '';
  logWarnSafe('API Refused', `${req.method} ${pathname} status=${error.statusCode} reason=${reason}${suppressed}`);
}

export function apiHandler<C = { params: Promise<Record<string, string | string[]>> }>(
  handler: (req: NextRequest, context: C) => Promise<NextResponse> | NextResponse,
): RouteHandler<C> {
  return async (req: NextRequest, context?: C) => {
    const pathname = pathOf(req);
    const shouldNeverCache = isNeverCacheApiRoute(pathname);
    try {
      assertAllowedOrigin(req, pathname);
      await assertBodyWithinCap(req);
      const res = await handler(withJsonBodyGuard(req), context as C);
      if (shouldNeverCache && res) {
        setNeverCacheHeaders(res);
      }
      return res;
    } catch (error) {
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
