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
import { logError } from '@/lib/log';
import { resolveMediaRewriteDestination } from '@/lib/mediaRewrites';
import { buildInternalLoopbackUrl } from '@/lib/internalLoopbackUrl';
import { isStoreLaunched } from '@/services/config/store-config.service';

const HEALTH_PREFIX = '/api/health';
const CRON_PREFIX = '/api/cron';
const MONITORING_TUNNEL_PATH = '/monitoring';
const REMOTE_PREVIEW_PATH = '/remote-preview';

const PROTECTED_ROUTES = ['/perfil', '/carrinho', '/completar-perfil']; // Adjust as needed
const ADMIN_ROUTES = ['/admin'];
// Developer / operator-only tooling. Not part of the storefront: reachable only
// with a valid ADMIN session, and a non-admin gets a 404 (never a login prompt).
const DEV_TOOL_ROUTES = ['/design-editor'];
// Pages only a signed-out visitor needs. A valid session is sent home instead
// (`google-login-session-handoff` D2) — never prompted to sign out first.
const GUEST_ONLY_ROUTES = ['/login', '/cadastro'];
// `/public` files (images, fonts, textures) need no session; resolving one for
// each would fire a refresh per asset on a returning buyer's first page load.
const STATIC_FILE = /\.[a-z0-9]+$/i;
const PRODUCT_DETAIL_PATH = /^\/produtos\/([^/]+)\/?$/;
const PRODUCT_NOT_FOUND_PATH = '/produtos/nao-encontrado';
// Set on the proxy's own fetch of the not-found page, so that request isn't checked again (recursion).
const NOT_FOUND_RENDER_HEADER = 'x-product-not-found-render';
const CLIENT_IP_HEADERS = ['x-forwarded-for', 'cf-connecting-ip'];
const ORIGIN_VERIFY_HEADER = 'x-origin-verify';
const API_PREFIX = '/api';
const INTERNAL_IMAGE_PREFIXES = ['/images/', '/illustrations/', '/brand/'] as const;
/**
 * Next.js `next-server` injects only these four socket/server forwarding headers when dispatching an
 * internal `MockedRequest` (`headers: {}`) through `proxy.ts`. Every external HTTP/Cloudflare/Railway
 * request carries additional headers (`host`, `x-railway-request-id`, `cf-connecting-ip`, `user-agent`,
 * `accept`, `cookie`, `x-origin-verify`, or `x-forwarded-proto: https`).
 */
const INTERNAL_IMAGE_ALLOWED_HEADERS = new Set([
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
]);

/**
 * Next.js Image Optimizer fetches `public/` assets through an in-process `MockedRequest`
 * (`method: 'GET'`, initial `headers: {}`, enriched by `next-server` with at most internal HTTP
 * forwarding headers). Allow only those exact subrequests before Edge Origin Lock and admin/dev-tool
 * IP gating; any external or proxy-forwarded request carries client/ingress headers (`host`,
 * `x-railway-request-id`, `cf-connecting-ip`, `user-agent`, `accept`, `x-forwarded-proto: https`)
 * and stays behind `Edge Origin Lock` (`403`).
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

/**
 * The proxy's own fetches target the local plain-HTTP loopback listener, so in
 * staging/production they still hit the same origin lock and virtual-host checks:
 * forward the caller's `X-Origin-Verify` and `Host` headers.
 */
function internalForwardHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {};
  const originVerify = request.headers.get(ORIGIN_VERIFY_HEADER);
  if (originVerify) headers[ORIGIN_VERIFY_HEADER] = originVerify;
  const host = request.headers.get('host');
  if (host) headers.host = host;
  return headers;
}

/**
 * Rotates the session through `/api/admin/auth/refresh` (admin) or
 * `/api/auth/refresh` (storefront) with the request's cookies.
 * `refused` is true only when the server rejected the refresh token itself
 * (401/403) — a dead session — as opposed to a transient failure.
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

/**
 * Resolves the request's session for the given realm (`admin-session-realm-tokens` D2):
 * a valid access token or, when missing or invalid and that realm's refresh token
 * is present, a silent refresh.
 */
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

/**
 * Applies the session outcome to an outgoing response: forwards fresh cookies
 * to the browser, or clears a refresh token the server refused (D5) so later
 * requests stop retrying it.
 */
function withSession<T extends NextResponse>(response: T, session: ResolvedSession): T {
  session.setCookies?.forEach(cookie => response.headers.append('Set-Cookie', cookie));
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
 * Where a route gated on the token's profile-complete flag sends the buyer, or
 * null to let them through. It runs after `resolveSession`, so it sees a
 * refreshed session as well as a valid one:
 * - `/carrinho` with an incomplete profile goes to `/completar-perfil`, with
 *   `returnTo` bringing the buyer back once the profile is saved
 *   (complete-profile-page-redesign D3). An address-only gap blocks it too
 *   (see "Route protection"). `/perfil` keeps its own client-side check.
 * - `/completar-perfil` with a complete profile has nothing to fill
 *   (`profile-field-edit-state` D7): a same-origin `returnTo`, else `/perfil`.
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
 * The detail page streams (Cache Components), so `notFound()` inside it cannot change an
 * already-sent 200. The status has to be decided before rendering: ask the cached product
 * read through the API. Fails open: any non-404 answer or error lets the page render.
 * A UUID-shaped reference is a legacy link: the answer also carries the product's slug,
 * so the caller can send the visitor to the canonical `/produtos/<slug>` URL.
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
 * Next ignores a status on a page rewrite, so the proxy serves the rendered not-found page
 * itself with a real 404. Returns null (render the page normally) if that page can't be fetched.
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

// The media origin (R2 custom domain) sits behind Cloudflare too and rejects
// requests carrying edge headers such as CF-Connecting-IP (error 1000 -> 403).
// Next deletes every inbound header not listed here before proxying, so only
// content negotiation and cache validators reach the bucket; cookies and the
// origin-verify secret never leave the app.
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

  // Sentry browser tunnel stays behind Cloudflare edge lock, skipping storefront session/launch lookup.
  if (pathname === MONITORING_TUNNEL_PATH) {
    return NextResponse.next();
  }

  // API calls stop here once the origin lock has passed: no storefront session resolution,
  // launch redirect or product lookup (each route authenticates itself).
  if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
    return NextResponse.next();
  }

  // `remote-preview-access`: opt-in passcode gate for reaching the dev server through
  // a public tunnel (see scripts/dev-remote.ts). No-op unless REMOTE_PREVIEW_MODE=1 —
  // never set outside an explicit `dev:remote` session. Runs before every other check
  // in this file, including the admin IP allowlist below, so a visitor must clear the
  // passcode before reaching any route this proxy covers.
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

  // Admin/dev-tool routes require the request's IP to be in ADMIN_IP_ALLOWLIST,
  // checked before any cookie/token logic and in every environment — no
  // dev/test bypass. Fails closed: an unset/empty allowlist denies all admin
  // access. A disallowed IP gets the same 404 an unauthorized admin request
  // already gets, so no response reveals whether the admin area exists.
  if (requiresAdmin && !isAllowedAdminIp(getClientIp(request))) {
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

  // ── ADMIN & DEV-TOOL REALM ──────────────────────────────────────────────────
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

  // ── STOREFRONT REALM ────────────────────────────────────────────────────────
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
      // A legacy `/produtos/<uuid>` link (cart, e-mail, order) keeps working: permanent redirect to the slug URL.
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
