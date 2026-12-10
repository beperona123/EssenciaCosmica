'use server';

import { cookies, headers } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { AuthService } from '@/services/auth.service';
import { getClientIp } from '@/lib/getClientIp';
import {
  clearSessionCookies,
  SESSION_HINT_COOKIE,
  setSessionCookies,
} from '@/lib/auth/sessionCookie';
import { remainingSessionMaxAgeSeconds } from '@/lib/auth/sessionConfig';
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
  if (!refreshToken) {
    if (cookieStore.get(SESSION_HINT_COOKIE)?.value) {
      clearSessionCookies(cookieStore);
    }
    return null;
  }

  try {
    const headerStore = await headers();
    const ip = getClientIp({ headers: headerStore });
    const userAgent = headerStore.get('user-agent');
    const { accessToken, refreshToken: newRefreshToken, expiresAt } = await AuthService.refreshSession(
      refreshToken,
      'storefront',
      ip,
      userAgent,
    );

    setSessionCookies(cookieStore, {
      accessToken,
      refreshToken: newRefreshToken,
      refreshMaxAge: expiresAt ? remainingSessionMaxAgeSeconds(expiresAt) : undefined,
    });

    const payload = await verifyAccessToken(accessToken, { audience: 'storefront' });
    return payload;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      clearSessionCookies(cookieStore);
    }
    // Returns null instead of an error, so it bypasses `toActionError`: an
    // expired or refused session is expected, an infrastructure failure is not.
    reportError(error, { surface: 'action', where: 'getUserAction' });
    return null;
  }
}
