import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { getClientIp, hasValidOriginVerify } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { isRemotePreviewEnabled, verifyRemotePreviewToken } from '@/lib/remote-preview-gate';
import {
  sessionCookieOptions,
  adminSessionCookieOptions,
  sessionHintCookieOptions,
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  ADMIN_ACCESS_TOKEN_COOKIE,
  ADMIN_REFRESH_TOKEN_COOKIE,
  SESSION_HINT_COOKIE,
} from '@/lib/auth/sessionCookie';
import { safeReturnTo, withReturnTo } from '@/lib/auth/returnTo';
import { isNeverCachePageRoute, setNeverCacheHeaders } from '@/lib/cache/never-cache-routes';
import type { SessionRealm } from '@/lib/auth/jwt';
import { isUuidShaped } from '@/lib/products/slug';
import { logError, logWarn } from '@/lib/log';
import { resolveMediaRewriteDestination } from '@/lib/mediaRewrites';
import { buildInternalLoopbackUrl } from '@/lib/internalLoopbackUrl';
import { isStoreLaunched } from '@/services/config/store-config.service';

const HEALTH_PREFIX = '/api/health';
const CRON_PREFIX = '/api/cron';
const MONITORING_TUNNEL_PATH = '/monitoring';
const REMOTE_PREVIEW_PATH = '/remote-preview';

const PROTECTED_ROUTES = ['/perfil', '/carrinho', '/completar-perfil'];
const ADMIN_ROUTES = ['/admin'];
// Ferramenta interna restrita a sessão ADMIN com 404 para não-admins
const DEV_TOOL_ROUTES = ['/design-editor'];
const GUEST_ONLY_ROUTES = ['/login', '/cadastro'];
// Arquivos estáticos de /public pulam sessão para evitar refresh por asset no primeiro carregamento
const STATIC_FILE = /\.[a-z0-9]+$/i;
const PRODUCT_DETAIL_PATH = /^\/produtos\/([^/]+)\/?$/;
const PRODUCT_NOT_FOUND_PATH = '/produtos/nao-encontrado';
// Marca o fetch interno da página 404 para evitar recursão no proxy
const NOT_FOUND_RENDER_HEADER = 'x-product-not-found-render';
const CLIENT_IP_HEADERS = ['x-forwarded-for', 'cf-connecting-ip'];
const ORIGIN_VERIFY_HEADER = 'x-origin-verify';
const API_PREFIX = '/api';
const INTERNAL_IMAGE_PREFIXES = ['/images/', '/illustrations/', '/brand/'] as const;
// Cabeçalhos internos injetados pelo next-server em MockedRequest do Image Optimizer
const INTERNAL_IMAGE_ALLOWED_HEADERS = new Set([
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
]);

/**
 * Permite apenas subrequests in-process do Image Optimizer do Next.js para assets em `public/`,
 * que chegam antes do Edge Origin Lock sem cabeçalhos de cliente ou ingress (como `host` ou `cf-connecting-ip`).
 * Qualquer requisição externa carrega cabeçalhos extras e segue sujeita ao bloqueio 403.
 */
function isInternalImageSubrequest(request: NextRequest): boolean {
  if (request.method !== 'GET') return false;
  const { pathname } = request.nextUrl;
  if (!INTERNAL_IMAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
  if (!STATIC_FILE.test(pathname) || pathname.includes('..') || pathname.includes('\\')) return false;
  const proto = request.headers.get('x-forwarded-proto');
  if (proto !== null && proto !== 'http') return false;
  for (const key of request.headers.keys()) {
    if (!INTERNAL_IMAGE_ALLOWED_HEADERS.has(key.toLowerCase())) return false;
  }
  return true;
}

// Propaga X-Origin-Verify e Host nos fetches locais em loopback para passar pelo origin lock em staging/produção
function internalForwardHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {};
  const originVerify = request.headers.get(ORIGIN_VERIFY_HEADER);
  if (originVerify) headers[ORIGIN_VERIFY_HEADER] = originVerify;
  const host = request.headers.get('host');
  if (host) headers.host = host;
  return headers;
}

/**
 * Rotaciona a sessão via endpoint de refresh do realm correspondente.
 * `refused` só é true quando o servidor rejeita o refresh token (401/403), diferenciando sessão morta de falha transitória.
 */
async function silentRefresh(request: NextRequest, realm: SessionRealm) {
  const refreshEndpoint = realm === 'admin' ? '/api/admin/auth/refresh' : '/api/auth/refresh';
  const accessCookieName = realm === 'admin' ? ADMIN_ACCESS_TOKEN_COOKIE : ACCESS_TOKEN_COOKIE;
  const refreshUrl = buildInternalLoopbackUrl(refreshEndpoint);

  const headers: Record<string, string> = {
    Cookie: request.headers.get('cookie') || '',
    ...internalForwardHeaders(request),
  };
  for (const name of CLIENT_IP_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  const userAgent = request.headers.get('user-agent');
  if (userAgent) headers['user-agent'] = userAgent;

  const refreshRes = await fetch(refreshUrl, { method: 'POST', headers });
  if (!refreshRes.ok) {
    return { refused: refreshRes.status === 401 || refreshRes.status === 403 };
  }

  const setCookies = refreshRes.headers.getSetCookie();
  const newAccessCookie = setCookies.find(c => c.startsWith(`${accessCookieName}=`));
  if (!newAccessCookie) return { refused: false };

  const newToken = newAccessCookie.split(';')[0].split('=')[1];
  return {
    refused: false,
    payload: await verifyAccessToken(newToken, { audience: realm, checkBlocklist: false }),
    setCookies,
  };
}

async function resolveSession(
  request: NextRequest,
  { realm, needsPayload }: { realm: SessionRealm; needsPayload: boolean },
) {
  const accessCookieName = realm === 'admin' ? ADMIN_ACCESS_TOKEN_COOKIE : ACCESS_TOKEN_COOKIE;
  const refreshCookieName = realm === 'admin' ? ADMIN_REFRESH_TOKEN_COOKIE : REFRESH_TOKEN_COOKIE;

  const token = request.cookies.get(accessCookieName)?.value;
  const payload = token ? await verifyAccessToken(token, { audience: realm, checkBlocklist: needsPayload }) : null;
  if (payload) return { payload, realm };

  if (!request.cookies.get(refreshCookieName)?.value) return { payload: null, realm };

  try {
    const refreshed = await silentRefresh(request, realm);
    if (!refreshed.setCookies) return { payload: null, realm, refused: refreshed.refused };

    for (const cookie of refreshed.setCookies) {
      const pair = cookie.split(';')[0];
      const eq = pair.indexOf('=');
      request.cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return { payload: refreshed.payload, realm, setCookies: refreshed.setCookies };
  } catch (error) {
    logError('proxy', 'Failed to refresh token in proxy', error);
    return { payload: null, realm };
  }
}

type ResolvedSession = Awaited<ReturnType<typeof resolveSession>>;

function withSession<T extends NextResponse>(response: T, session: ResolvedSession): T {
  session.setCookies?.forEach(cookie => response.headers.append('Set-Cookie', cookie));
  // Limpa refresh token recusado pelo servidor para interromper novas tentativas
  if (session.refused) {
    const refreshCookieName = session.realm === 'admin' ? ADMIN_REFRESH_TOKEN_COOKIE : REFRESH_TOKEN_COOKIE;
    const cookieOpts = session.realm === 'admin' ? adminSessionCookieOptions(0) : sessionCookieOptions(0);
    response.cookies.set(refreshCookieName, '', cookieOpts);
    if (session.realm === 'storefront') {
      response.cookies.set(SESSION_HINT_COOKIE, '', sessionHintCookieOptions(0));
    }
  }
  return response;
}

/**
 * Decide redirecionamento por completude de perfil após `resolveSession`.
 * `/carrinho` bloqueia inclusive pendência apenas de endereço, enquanto `/perfil` mantém checagem própria no cliente.
 */
function profileGateDestination(request: NextRequest, payload: { isProfileComplete?: boolean }): URL | string | null {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/carrinho') && payload.isProfileComplete === false) {
    const url = new URL('/completar-perfil', request.url);
    url.searchParams.set('returnTo', pathname + (request.nextUrl.search ?? ''));
    return url;
  }
  if (pathname === '/completar-perfil' && payload.isProfileComplete === true) {
    const destination = safeReturnTo(request.nextUrl.searchParams?.get('returnTo'));
    return destination === '/' ? '/perfil' : destination;
  }
  return null;
}

/**
 * A página de produto faz streaming (Cache Components), então `notFound()` nela não altera o status 200 já enviado.
 * Consulta a API antes de renderizar (fail-open em erro/não-404) e retorna o slug canônico quando a referência é UUID legado.
 */
type ProductLookup = { unknown: true } | { unknown: false; slug: string | null };

async function lookupProduct(request: NextRequest, ref: string): Promise<ProductLookup> {
  try {
    const res = await fetch(buildInternalLoopbackUrl(`/api/products/${ref}`), {
      headers: internalForwardHeaders(request),
      signal: AbortSignal.timeout(3000),
    });
    if (res.status === 404) return { unknown: true };
    if (res.status !== 200 || !isUuidShaped(ref)) return { unknown: false, slug: null };
    const body = (await res.json()) as { data?: { slug?: unknown } };
    return { unknown: false, slug: typeof body.data?.slug === 'string' ? body.data.slug : null };
  } catch {
    return { unknown: false, slug: null };
  }
}

/**
 * Next.js ignora status customizado em rewrite de página, então o proxy serve o HTML da página not-found com status 404 real.
 * Retorna null se o fetch falhar, deixando a renderização normal seguir.
 */
async function renderProductNotFound(request: NextRequest): Promise<NextResponse | null> {
  try {
    const res = await fetch(buildInternalLoopbackUrl(PRODUCT_NOT_FOUND_PATH), {
      headers: { [NOT_FOUND_RENDER_HEADER]: '1', ...internalForwardHeaders(request) },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return new NextResponse(await res.text(), {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  } catch {
    return null;
  }
}

// A origem de mídia (R2 atrás do Cloudflare) rejeita headers de edge como CF-Connecting-IP (erro 1000/403)
// Filtra apenas negociação de conteúdo e cache para não vazar cookies nem X-Origin-Verify ao bucket
const MEDIA_REWRITE_HEADER_ALLOWLIST = [
  'accept',
  'accept-encoding',
  'if-none-match',
  'if-modified-since',
  'range',
  'user-agent',
] as const;

function buildMediaRewriteHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  for (const name of MEDIA_REWRITE_HEADER_ALLOWLIST) {
    const value = incoming.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === HEALTH_PREFIX || pathname.startsWith(`${HEALTH_PREFIX}/`)) {
    return NextResponse.next();
  }

  if (isInternalImageSubrequest(request)) {
    return NextResponse.next();
  }

  const isCronRoute = pathname === CRON_PREFIX || pathname.startsWith(`${CRON_PREFIX}/`);
  const tier = process.env.APP_ENV?.trim();
  const isEdgeLockedTier = tier === 'staging' || tier === 'production';
  if (isEdgeLockedTier && !isCronRoute && !hasValidOriginVerify(request.headers)) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  if (isCronRoute) {
    return NextResponse.next();
  }

  // Túnel do Sentry exige edge lock mas pula sessão e checagem de lançamento
  if (pathname === MONITORING_TUNNEL_PATH) {
    return NextResponse.next();
  }

  // Rotas /api autenticam por conta própria e pulam resolução de sessão de página e lookup de produto
  if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
    return NextResponse.next();
  }

  // Gate opcional de preview remoto via REMOTE_PREVIEW_MODE=1 roda antes de todas as demais checagens
  if (isRemotePreviewEnabled() && pathname !== REMOTE_PREVIEW_PATH) {
    const previewToken = request.cookies.get('remotePreview')?.value;
    if (!(await verifyRemotePreviewToken(previewToken))) {
      const url = new URL(REMOTE_PREVIEW_PATH, request.url);
      url.searchParams.set('returnTo', pathname);
      return NextResponse.redirect(url);
    }
  }

  const isProtectedRoute = PROTECTED_ROUTES.some(route => pathname.startsWith(route));
  const isAdminRoute = ADMIN_ROUTES.some(route => pathname.startsWith(route));
  const isDevToolRoute = DEV_TOOL_ROUTES.some(route => pathname === route || pathname.startsWith(`${route}/`));
  const requiresAdmin = isAdminRoute || isDevToolRoute;
  const isAdminLogin = pathname === '/admin/login';

  // Exige IP em ADMIN_IP_ALLOWLIST antes de validar sessão (fail-closed) e retorna 404 para ocultar a área admin
  const clientIp = requiresAdmin ? getClientIp(request) : '';
  if (requiresAdmin && !isAllowedAdminIp(clientIp)) {
    if (tier === 'dev') {
      logWarn(
        'admin-ip-allowlist',
        `Acesso a ${pathname} recusado para IP ${clientIp || '(vazio)'}. Adicione este IP em ADMIN_IP_ALLOWLIST no .env.`,
      );
    }
    return new NextResponse('Not Found', { status: 404 });
  }

  if (pathname.startsWith('/media/')) {
    const mediaDestination = resolveMediaRewriteDestination(pathname, process.env);
    if (mediaDestination) {
      return NextResponse.rewrite(new URL(mediaDestination), {
        request: { headers: buildMediaRewriteHeaders(request.headers) },
      });
    }
  }

  if (!requiresAdmin && !isProtectedRoute && STATIC_FILE.test(pathname)) {
    return NextResponse.next();
  }

  const isPersonalPage = isNeverCachePageRoute(pathname);
  const withCache = <T extends NextResponse>(res: T): T => {
    if (isPersonalPage) setNeverCacheHeaders(res);
    if (tier === 'staging') res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return res;
  };

  if (requiresAdmin) {
    const session = await resolveSession(request, {
      realm: 'admin',
      needsPayload: true,
    });
    const { payload } = session;

    const next = () => withCache(withSession(
      session.setCookies ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next(),
      session,
    ));
    const redirect = (to: string | URL) => withCache(withSession(NextResponse.redirect(new URL(to, request.url)), session));
    const notFound = () => withCache(withSession(new NextResponse('Not Found', { status: 404 }), session));

    if (isAdminLogin) {
      return payload?.role === 'ADMIN' ? redirect('/admin') : next();
    }

    if (!payload || payload.role !== 'ADMIN') {
      const customerToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
      const customerRefresh = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
      const hasCustomerSession =
        (customerToken && (await verifyAccessToken(customerToken, { audience: 'storefront', checkBlocklist: false }))) ||
        customerRefresh;

      if (hasCustomerSession) {
        return notFound();
      }

      if (isDevToolRoute) return notFound();
      return redirect('/admin/login');
    }

    return next();
  }

  const isGuestOnly = GUEST_ONLY_ROUTES.includes(pathname);
  const session = await resolveSession(request, {
    realm: 'storefront',
    needsPayload: isGuestOnly || isProtectedRoute,
  });
  const { payload } = session;

  const next = () => withCache(withSession(
    session.setCookies ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next(),
    session,
  ));
  const redirect = (to: string | URL, status?: 307 | 308) =>
    withCache(withSession(NextResponse.redirect(new URL(to, request.url), status), session));

  const storeLaunched = await isStoreLaunched();
  if (storeLaunched && pathname === '/em-breve') {
    return redirect('/');
  }

  if (!storeLaunched) {
    const adminToken = request.cookies.get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;
    const adminPayload = adminToken
      ? await verifyAccessToken(adminToken, { audience: 'admin', checkBlocklist: false })
      : null;
    const hasAdminSession = adminPayload?.role === 'ADMIN';
    const isAllowlistedIp = isAllowedAdminIp(getClientIp(request));

    if (!hasAdminSession && !isAllowlistedIp) {
      if (pathname === '/em-breve' || (pathname === REMOTE_PREVIEW_PATH && isRemotePreviewEnabled())) {
        return next();
      }
      return redirect('/em-breve');
    }
  }

  if (isGuestOnly) {
    return payload ? redirect(safeReturnTo(request.nextUrl.searchParams?.get('returnTo'))) : next();
  }

  const productRef = PRODUCT_DETAIL_PATH.exec(pathname)?.[1];
  if (productRef && !request.headers.get(NOT_FOUND_RENDER_HEADER)) {
    const product = await lookupProduct(request, productRef);
    if (product.unknown) {
      const notFoundPage = await renderProductNotFound(request);
      if (notFoundPage) return withCache(withSession(notFoundPage, session));
    } else if (product.slug && product.slug !== productRef) {
      // Redireciona links legados /produtos/<uuid> permanentemente para a URL canônica com slug
      return redirect(`/produtos/${product.slug}${request.nextUrl.search ?? ''}`, 308);
    }
  }

  if (!isProtectedRoute) {
    return next();
  }

  if (!payload) {
    return redirect(withReturnTo('/login', pathname + (request.nextUrl.search ?? '')));
  }

  const gated = profileGateDestination(request, payload);
  return gated ? redirect(gated) : next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
