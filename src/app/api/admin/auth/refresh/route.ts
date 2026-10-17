import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { apiHandler } from '@/lib/apiHandler';
import { AuthenticationError, AuthorizationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { isAllowedAdminIp } from '@/lib/adminIpAllowlist';
import {
  ACCESS_TOKEN_MAX_AGE,
  REFRESH_TOKEN_MAX_AGE,
  adminSessionCookieOptions,
  ADMIN_ACCESS_TOKEN_COOKIE,
  ADMIN_REFRESH_TOKEN_COOKIE,
} from '@/lib/auth/sessionCookie';

export const POST = apiHandler(async (req: NextRequest) => {
  const ip = getClientIp(req);
  if (!isAllowedAdminIp(ip)) {
    throw new AuthorizationError('Acesso não autorizado.');
  }

  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(ADMIN_REFRESH_TOKEN_COOKIE)?.value;

  if (!refreshToken) {
    throw new AuthenticationError('Refresh token não fornecido');
  }

  try {
    const { accessToken, refreshToken: newRefreshToken } = await AuthService.refreshSession(refreshToken, 'admin', ip);

    cookieStore.set(ADMIN_ACCESS_TOKEN_COOKIE, accessToken, adminSessionCookieOptions(ACCESS_TOKEN_MAX_AGE));

    // No refresh token on the grace path: leave the browser's cookie as the winning refresh set it.
    if (newRefreshToken) {
      cookieStore.set(ADMIN_REFRESH_TOKEN_COOKIE, newRefreshToken, adminSessionCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      cookieStore.delete(ADMIN_ACCESS_TOKEN_COOKIE);
      cookieStore.delete(ADMIN_REFRESH_TOKEN_COOKIE);
    }
    throw error;
  }
});
