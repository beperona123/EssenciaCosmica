import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { isRemotePreviewEnabled, verifyRemotePreviewToken } from '@/lib/remote-preview-gate';
import { sessionCookieOptions } from '@/lib/auth/sessionCookie';
import { safeReturnTo, withReturnTo } from '@/lib/auth/returnTo';
import { isNeverCachePageRoute, setNeverCacheHeaders } from '@/lib/cache/never-cache-routes';

const REMOTE_PREVIEW_PATH = '/remote-preview';

const PROTECTED_ROUTES = ['/perfil', '/carrinho', '/completar-perfil']; // Adjust as needed
const ADMIN_ROUTES = ['/admin'];
// Developer / operator-only tooling. Not part of the storefront: reachable only
// with a valid ADMIN session, and a non-admin gets a 404 (never a login prompt).
// `/tarot` also covers `/tarot/config`.
const DEV_TOOL_ROUTES = ['/tarot', '/tarotconfig', '/design-editor'];
// Pages only a signed-out visitor needs. A valid session is sent home instead
// (`google-login-session-handoff` D2) — never prompted to sign out first.
const GUEST_ONLY_ROUTES = ['/login', '/cadastro'];
// `/public` files (images, fonts, textures) need no session; resolving one for
// each would fire a refresh per asset on a returning buyer's first page load.
const STATIC_FILE = /\.[a-z0-9]+$/i;
const CLIENT_IP_HEADERS = ['x-forwarded-for', 'cf-connecting-ip'];

/**
 * Rotates the session through `/api/auth/refresh` with the request's cookies.
 * `refused` is true only when the server rejected the refresh token itself
 * (401/403) — a dead session — as opposed to a transient failure.
 */
async function silentRefresh(request: NextRequest) {
  const refreshUrl = new URL('/api/auth/refresh', request.url);
  // The client's IP headers ride along so the rotated `Session` keeps the real
  // client IP (`getClientIp`) instead of this loopback call's.
  const headers: Record<string, string> = { Cookie: request.headers.get('cookie') || '' };
  for (const name of CLIENT_IP_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  // No client-side timeout on purpose: aborting can't stop the route from
  // rotating the session server-side, and a dropped rotation would strand the
  // browser on a refresh token that dies when its grace window ends.
  const refreshRes = await fetch(refreshUrl.toString(), { method: 'POST', headers });
  if (!refreshRes.ok) {
    return { refused: refreshRes.status === 401 || refreshRes.status === 403 };
  }

  const setCookies = refreshRes.headers.getSetCookie();
  const newAccessCookie = setCookies.find(c => c.startsWith('accessToken='));
  if (!newAccessCookie) return { refused: false };

  const newToken = newAccessCookie.split(';')[0].split('=')[1];
  // Just minted: its jti can't be on the blocklist yet, so skip the Redis lookup.
  return { refused: false, payload: await verifyAccessToken(newToken, { checkBlocklist: false }), setCookies };
}

/**
 * Resolves the request's session once, before any route branching
 * (`session-state-consistency` D1): a valid access token or, when it is missing
 * or invalid and a refresh token is present, a silent refresh. This runs for
 * every matched request (pages, RSC navigations, Server Actions), so a
 * returning buyer is signed in on any route, not only on guarded ones.
 *
 * A successful refresh is also written onto `request.cookies`, which rewrites
 * the request's `Cookie` header; the responses below forward it upstream so the
 * page and any Server Action in this same request already see the new session (D2).
 */
async function resolveSession(request: NextRequest, { needsPayload }: { needsPayload: boolean }) {
  const token = request.cookies.get('accessToken')?.value;
  // Public routes never branch on the payload, so they skip the Redis blocklist
  // lookup: a local signature + expiry check decides whether to refresh, and
  // `getUserAction` still verifies fully (blocklist included) when it reads it.
  const payload = token ? await verifyAccessToken(token, { checkBlocklist: needsPayload }) : null;
  if (payload) return { payload };

  if (!request.cookies.get('refreshToken')?.value) return { payload: null };

  try {
    const refreshed = await silentRefresh(request);
    if (!refreshed.setCookies) return { payload: null, refused: refreshed.refused };

    for (const cookie of refreshed.setCookies) {
      const pair = cookie.split(';')[0];
      const eq = pair.indexOf('=');
      request.cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return { payload: refreshed.payload, setCookies: refreshed.setCookies };
  } catch (error) {
    // Network failure: transient. Handled by serving this request as
    // a guest (guarded routes still redirect) and keeping the cookies, so the
    // next request retries the refresh.
    console.error('Failed to refresh token in proxy:', error);
    return { payload: null };
  }
}

type ResolvedSession = Awaited<ReturnType<typeof resolveSession>>;

/**
 * Applies the session outcome to an outgoing response: forwards fresh cookies
 * to the browser, or clears a refresh token the server refused (D5) so later
 * requests stop retrying it. The access token is left alone: a stale request's
 * refusal must not wipe one a concurrent refresh has just set.
 */
function withSession<T extends NextResponse>(response: T, session: ResolvedSession): T {
  session.setCookies?.forEach(cookie => response.headers.append('Set-Cookie', cookie));
  if (session.refused) {
    response.cookies.set('refreshToken', '', sessionCookieOptions(0));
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

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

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

  if (!requiresAdmin && !isProtectedRoute && STATIC_FILE.test(pathname)) {
    return NextResponse.next();
  }

  const isGuestOnly = GUEST_ONLY_ROUTES.includes(pathname);
  // Only guest-only and guarded routes branch on the payload; public routes just
  // need an expired session refreshed.
  const session = await resolveSession(request, {
    needsPayload: isGuestOnly || isProtectedRoute || requiresAdmin,
  });
  const { payload } = session;
  const isPersonalPage = isNeverCachePageRoute(pathname);
  const withCache = <T extends NextResponse>(res: T): T => {
    if (isPersonalPage) setNeverCacheHeaders(res);
    return res;
  };
  // Passes the request on, carrying any refreshed cookies upstream (D2) — the
  // request-header override only when a refresh actually rewrote them.
  const next = () => withCache(withSession(
    session.setCookies ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next(),
    session,
  ));
  const redirect = (to: string | URL) => withCache(withSession(NextResponse.redirect(new URL(to, request.url)), session));
  const notFound = () => withCache(withSession(new NextResponse('Not Found', { status: 404 }), session));

  // A live session — even one whose 15-minute access token just expired — is
  // sent on (its safe `returnTo`, else home) rather than shown the login or
  // sign-up page.
  if (isGuestOnly) {
    return payload ? redirect(safeReturnTo(request.nextUrl.searchParams?.get('returnTo'))) : next();
  }

  if (!isProtectedRoute && !isAdminRoute && !isDevToolRoute) {
    return next();
  }

  // The admin login page is open to everyone; an admin session skips it.
  if (isAdminLogin) {
    return payload?.role === 'ADMIN' ? redirect('/admin') : next();
  }

  if (!payload) {
    // Dev-tool routes never advertise a login page — a non-authenticated hit is a 404.
    if (isDevToolRoute) return notFound();
    if (isAdminRoute) return redirect('/admin/login');
    // Back to the page that asked for the login once it succeeds
    // (auth "Login returns to the page that required it").
    return redirect(withReturnTo('/login', pathname + (request.nextUrl.search ?? '')));
  }

  if (requiresAdmin && payload.role !== 'ADMIN') {
    return notFound();
  }

  const gated = profileGateDestination(request, payload);
  return gated ? redirect(gated) : next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
