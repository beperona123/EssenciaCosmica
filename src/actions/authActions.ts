'use server';

import { cookies, headers } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthService } from '@/services/auth.service';
import { getClientIp } from '@/lib/getClientIp';
import { ACCESS_TOKEN_MAX_AGE, REFRESH_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';
import { AuthorizationError } from '@/lib/errors';
import { reportError } from '@/lib/monitoring/reportError';

export async function getUserAction() {
  const cookieStore = await cookies();
  const token = cookieStore.get('accessToken')?.value;
  
  if (token) {
    const payload = await verifyAccessToken(token, { audience: 'storefront' });
    if (payload) return payload; // contains { userId, role }
  }

  const refreshToken = cookieStore.get('refreshToken')?.value;
  if (!refreshToken) return null;

  try {
    const headerStore = await headers();
    const ip = getClientIp({ headers: headerStore });
    const { accessToken, refreshToken: newRefreshToken } = await AuthService.refreshSession(
      refreshToken,
      'storefront',
      ip,
    );

    cookieStore.set('accessToken', accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (newRefreshToken) {
      cookieStore.set('refreshToken', newRefreshToken, sessionCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    const payload = await verifyAccessToken(accessToken, { audience: 'storefront' });
    return payload;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      cookieStore.delete('accessToken');
      cookieStore.delete('refreshToken');
    }
    // Returns null instead of an error, so it bypasses `toActionError`: an
    // expired or refused session is expected, an infrastructure failure is not.
    reportError(error, { surface: 'action', where: 'getUserAction' });
    return null;
  }
}
