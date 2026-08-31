import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';

const PROTECTED_ROUTES = ['/perfil', '/carrinho']; // Adjust as needed
const ADMIN_ROUTES = ['/admin'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtectedRoute = PROTECTED_ROUTES.some(route => pathname.startsWith(route));
  const isAdminRoute = ADMIN_ROUTES.some(route => pathname.startsWith(route));

  // Bypass auth for E2E tests
  if (process.env.NODE_ENV === 'test' || process.env.NEXT_PUBLIC_E2E_TEST === 'true') {
    return NextResponse.next();
  }

  if (!isProtectedRoute && !isAdminRoute) {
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

            if (isAdminRoute && payload?.role !== 'ADMIN') {
              return new NextResponse('Not Found', { status: 404 });
            }
            return response;
          }
        }
      } catch (error) {
        console.error('Failed to refresh token in middleware:', error);
      }
    }

    if (isAdminRoute) {
      return new NextResponse('Not Found', { status: 404 });
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (isAdminRoute && payload.role !== 'ADMIN') {
    return new NextResponse('Not Found', { status: 404 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
