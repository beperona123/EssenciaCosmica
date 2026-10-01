import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import { isRemotePreviewEnabled, verifyRemotePreviewToken } from '@/lib/remote-preview-gate';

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

/**
 * Rotates the session through `/api/auth/refresh` with the request's cookies.
 * Returns the new access token's payload (null if it doesn't verify) and the
 * Set-Cookie headers to forward, or null when the refresh was refused.
 */
async function silentRefresh(request: NextRequest) {
  const refreshUrl = new URL('/api/auth/refresh', request.url);
  const refreshRes = await fetch(refreshUrl.toString(), {
    method: 'POST',
    headers: { Cookie: request.headers.get('cookie') || '' }
  });
  if (!refreshRes.ok) return null;

  const setCookies = refreshRes.headers.getSetCookie();
  const newAccessCookie = setCookies.find(c => c.startsWith('accessToken='));
  if (!newAccessCookie) return null;

  const newToken = newAccessCookie.split(';')[0].split('=')[1];
  return { payload: await verifyAccessToken(newToken), setCookies };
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

  // A live session — even one whose 15-minute access token just expired — is
  // sent home rather than shown the login or sign-up page.
  if (GUEST_ONLY_ROUTES.includes(pathname)) {
    const token = request.cookies.get('accessToken')?.value;
    if (token && (await verifyAccessToken(token))) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    if (request.cookies.get('refreshToken')?.value) {
      try {
        const refreshed = await silentRefresh(request);
        if (refreshed?.payload) {
          const response = NextResponse.redirect(new URL('/', request.url));
          refreshed.setCookies.forEach(cookie => response.headers.append('Set-Cookie', cookie));
          return response;
        }
      } catch (error) {
        console.error('Failed to refresh token in middleware:', error);
      }
    }
    return NextResponse.next();
  }

  if (!isProtectedRoute && !isAdminRoute && !isDevToolRoute) {
    return NextResponse.next();
  }

  // Se for a página de login do admin, tentamos verificar o token. Se não tiver, deixa passar.
  if (isAdminLogin) {
    const token = request.cookies.get('accessToken')?.value;
    if (!token) return NextResponse.next();

    // Se tiver token, vamos validar para ver se redireciona pro admin
    let payload = null;
    try {
      payload = await verifyAccessToken(token);
    } catch {
      return NextResponse.next();
    }

    if (payload?.role === 'ADMIN') {
      return NextResponse.redirect(new URL('/admin', request.url));
    }
    return NextResponse.next();
  }

  const token = request.cookies.get('accessToken')?.value;
  let payload = token ? await verifyAccessToken(token) : null;

  if (!payload) {
    const refreshToken = request.cookies.get('refreshToken')?.value;

    if (refreshToken) {
      try {
        const refreshed = await silentRefresh(request);
        if (refreshed) {
          payload = refreshed.payload;
          const response = NextResponse.next();
          refreshed.setCookies.forEach(cookie => response.headers.append('Set-Cookie', cookie));

          if (requiresAdmin && payload?.role !== 'ADMIN') {
            return new NextResponse('Not Found', { status: 404 });
          }
          return response;
        }
      } catch (error) {
        console.error('Failed to refresh token in middleware:', error);
      }
    }

    // Dev-tool routes never advertise a login page — a non-authenticated hit is a 404.
    if (isDevToolRoute) {
      return new NextResponse('Not Found', { status: 404 });
    }
    if (isAdminRoute) {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (requiresAdmin && payload.role !== 'ADMIN') {
    return new NextResponse('Not Found', { status: 404 });
  }

  // `/carrinho` is gated server-side on the token's profile-complete flag (see
  // "Route protection" — an address-only gap still blocks the cart, same as
  // missing cpf/phone). `/perfil` keeps its own client-side check instead.
  if (pathname.startsWith('/carrinho') && payload.isProfileComplete === false) {
    // `returnTo` brings the buyer back to the cart once the profile is saved
    // (complete-profile-page-redesign D3).
    const url = new URL('/completar-perfil', request.url);
    url.searchParams.set('returnTo', pathname + (request.nextUrl.search ?? ''));
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
