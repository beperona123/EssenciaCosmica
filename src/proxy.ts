import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';

const PROTECTED_ROUTES = ['/perfil', '/carrinho', '/completar-perfil']; // Adjust as needed
const ADMIN_ROUTES = ['/admin'];
// Developer / operator-only tooling. Not part of the storefront: reachable only
// with a valid ADMIN session, and a non-admin gets a 404 (never a login prompt).
// `/tarot` also covers `/tarot/config`.
const DEV_TOOL_ROUTES = ['/tarot', '/tarotconfig', '/design-editor'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtectedRoute = PROTECTED_ROUTES.some(route => pathname.startsWith(route));
  const isAdminRoute = ADMIN_ROUTES.some(route => pathname.startsWith(route));
  const isDevToolRoute = DEV_TOOL_ROUTES.some(route => pathname === route || pathname.startsWith(`${route}/`));
  const requiresAdmin = isAdminRoute || isDevToolRoute;
  const isAdminLogin = pathname === '/admin/login';

  // Bypass auth only for `next dev` and Jest — manual local click-through of the
  // admin UI without a login. The Playwright e2e server runs a production build
  // and keeps the guard ON: e2e specs sign in for real, and the auth/profile
  // redirect specs depend on the proxy actually enforcing.
  if (process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development') {
    return NextResponse.next();
  }

  if (!isProtectedRoute && !isAdminRoute && !isDevToolRoute) {
    return NextResponse.next();
  }

  // Se for a página de login do admin, tentamos verificar o token. Se não tiver, deixa passar.
  if (isAdminLogin) {
    let token = request.cookies.get('accessToken')?.value;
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

  let token = request.cookies.get('accessToken')?.value;
  let payload = token ? await verifyAccessToken(token) : null;

  if (!payload) {
    const refreshToken = request.cookies.get('refreshToken')?.value;

    if (refreshToken) {
      try {
        const refreshUrl = new URL('/api/auth/refresh', request.url);
        const refreshRes = await fetch(refreshUrl.toString(), {
          method: 'POST',
          headers: { Cookie: request.headers.get('cookie') || '' }
        });

        if (refreshRes.ok) {
          const setCookies = refreshRes.headers.getSetCookie();
          const newAccessCookie = setCookies.find(c => c.startsWith('accessToken='));

          if (newAccessCookie) {
            token = newAccessCookie.split(';')[0].split('=')[1];
            payload = await verifyAccessToken(token);

            const response = NextResponse.next();
            setCookies.forEach(cookie => response.headers.append('Set-Cookie', cookie));

            if (requiresAdmin && payload?.role !== 'ADMIN') {
              return new NextResponse('Not Found', { status: 404 });
            }
            return response;
          }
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

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
