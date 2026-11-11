import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { AuthenticationError, ConflictError } from '@/lib/errors';
import { isMockEnabled, publicAppUrl } from '@/lib/env';
import { googleTokenResponseSchema, googleUserInfoSchema } from '@/lib/auth/google-oauth.schema';
import { ACCESS_TOKEN_MAX_AGE, REFRESH_TOKEN_MAX_AGE, sessionCookieOptions } from '@/lib/auth/sessionCookie';
import {
  GOOGLE_RETURN_TO_COOKIE,
  GOOGLE_RETURN_TO_COOKIE_DELETE,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_COOKIE_DELETE,
  isMatchingState,
} from '@/lib/auth/googleOAuthState';
import { safeReturnTo, withReturnTo } from '@/lib/auth/returnTo';
import { apiHandler } from '@/lib/apiHandler';
import { logError } from '@/lib/log';

/**
 * When set, the token/userinfo exchange below returns canned data (read off
 * `mock_email`/`mock_name` query params a test controls) instead of calling
 * the real Google APIs — no network, no real OAuth app. Mirrors
 * `AbacatePayService`'s `MOCK_ABACATEPAY` (presence-gated, never set outside
 * `.env.test` / e2e). Exists so Playwright e2e can drive this route's real
 * profile-completeness branching end-to-end (see `enforce-profile-completeness`)
 * while the *external* Google leg — which Playwright cannot intercept, since
 * it's a server-side fetch, not a browser request — stays deterministic.
 */
function isGoogleAuthMocked(): boolean {
  return isMockEnabled('MOCK_GOOGLE_AUTH');
}

// Every redirect below is built on publicAppUrl(), never req.url: behind a proxy (the
// dev:remote ngrok tunnel, CloudFront) req.url carries the server's own host, which sent
// the browser to localhost after Google. /api/auth/google already keeps visitors on this host.
export const GET = apiHandler(async (req: NextRequest) => {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');

  // The state cookie is single-use: read it, then drop it whatever the outcome
  // (`google-sign-in-feedback` D2).
  const cookieStore = await cookies();
  const storedState = cookieStore.get(GOOGLE_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_STATE_COOKIE_DELETE);
  const returnTo = safeReturnTo(cookieStore.get(GOOGLE_RETURN_TO_COOKIE)?.value);
  cookieStore.delete(GOOGLE_RETURN_TO_COOKIE_DELETE);
  // A failed or cancelled sign-in goes back to /login still carrying the
  // destination, so the next attempt (password or Google) lands there.
  const loginError = (code: string, destination: string) => withReturnTo('/login', destination, { error: code });

  if (searchParams.get('error') === 'access_denied') {
    return NextResponse.redirect(new URL(loginError('GOOGLE_CANCELLED', returnTo), publicAppUrl()));
  }
  if (!isMatchingState(searchParams.get('state'), storedState)) {
    return NextResponse.redirect(new URL(loginError('GOOGLE_STATE_MISMATCH', returnTo), publicAppUrl()));
  }
  if (!code) {
    return NextResponse.redirect(new URL(loginError('NO_CODE', returnTo), publicAppUrl()));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = `${publicAppUrl()}/api/auth/google/callback`;

  try {
    let rawUserInfo: unknown;

    if (isGoogleAuthMocked()) {
      const mockVerified = searchParams.get('mock_verified');
      const verified_email = mockVerified !== null ? mockVerified === 'true' : true;
      rawUserInfo = {
        email: searchParams.get('mock_email') ?? undefined,
        name: searchParams.get('mock_name') ?? undefined,
        verified_email,
      };
    } else {
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId!,
          client_secret: clientSecret!,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      const tokenData: unknown = await tokenResponse.json();
      const token = googleTokenResponseSchema.safeParse(tokenData);

      if (!tokenResponse.ok || !token.success) {
        const errorDetail = typeof tokenData === 'object' && tokenData !== null && 'error' in tokenData
          ? String((tokenData as { error?: unknown }).error)
          : 'invalid_shape';
        logError('auth/google/callback', `Google token exchange failed (HTTP ${tokenResponse.status}, code: ${errorDetail})`);
        return NextResponse.redirect(new URL(loginError('GOOGLE_AUTH_FAILED', returnTo), publicAppUrl()));
      }

      const userResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${token.data.access_token}` },
      });

      if (!userResponse.ok) {
        return NextResponse.redirect(new URL(loginError('GOOGLE_USER_FETCH_FAILED', returnTo), publicAppUrl()));
      }
      rawUserInfo = await userResponse.json();
    }

    // Real and mocked identities go through the same contract (environment-tiers D5).
    const userInfo = googleUserInfoSchema.safeParse(rawUserInfo);
    if (!userInfo.success) {
      logError('auth/google/callback', `Google userinfo fora do contrato esperado: ${userInfo.error.issues.map((i) => i.path.join('.')).join(', ')}`);
      const isUnverified = userInfo.error.issues.every((i) => i.path.includes('verified_email'));
      const errorCode = isUnverified ? 'GOOGLE_AUTH_FAILED' : 'GOOGLE_USER_FETCH_FAILED';
      return NextResponse.redirect(new URL(loginError(errorCode, returnTo), publicAppUrl()));
    }
    const userData = userInfo.data;

    const { accessToken, refreshToken, isNewUser, isProfileComplete } = await AuthService.googleLoginOrRegister(
      userData.email,
      userData.name || 'User'
    );

    cookieStore.set('accessToken', accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));
    cookieStore.set('refreshToken', refreshToken, sessionCookieOptions(REFRESH_TOKEN_MAX_AGE));

    // A brand-new account never has cpf/phone/address, so it always lands on
    // /completar-perfil. Neither it nor a returning buyer gets a notice. Both
    // end up on the page that asked for the login, when there was one.
    if (isNewUser || !isProfileComplete) {
      return NextResponse.redirect(new URL(withReturnTo('/completar-perfil', returnTo), publicAppUrl()));
    }
    return NextResponse.redirect(new URL(returnTo, publicAppUrl()));

  } catch (error) {
    logError('auth/google/callback', 'Google OAuth Error', error);
    if (error instanceof ConflictError && error.code === 'OAUTH_CONFLICT') {
      return NextResponse.redirect(new URL(loginError('OAUTH_CONFLICT', returnTo), publicAppUrl()));
    }
    if (error instanceof AuthenticationError && error.code === 'GOOGLE_AUTH_FAILED') {
      return NextResponse.redirect(new URL(loginError('GOOGLE_AUTH_FAILED', returnTo), publicAppUrl()));
    }
    return NextResponse.redirect(new URL(loginError('INTERNAL_ERROR', returnTo), publicAppUrl()));
  }
});
