import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessToken } from '@/lib/auth/jwt';

const PROTECTED_ROUTES = ['/perfil', '/carrinho']; // Adjust as needed
const ADMIN_ROUTES = ['/admin'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtectedRoute = PROTECTED_ROUTES.some(route => pathname.startsWith(route));
  const isAdminRoute = ADMIN_ROUTES.some(route => pathname.startsWith(route));

  if (!isProtectedRoute && !isAdminRoute) {
    return NextResponse.next();
  }

  const token = request.cookies.get('accessToken')?.value;

  if (!token) {
    if (isAdminRoute) {
       return new NextResponse('Not Found', { status: 404 });
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const payload = await verifyAccessToken(token);

  if (!payload) {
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
