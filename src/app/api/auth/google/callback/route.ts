import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { AuthenticationError, ConflictError } from '@/lib/errors';
import { isMockEnabled, publicAppUrl } from '@/lib/env';
import { googleTokenResponseSchema, googleUserInfoSchema } from '@/lib/auth/google-oauth.schema';
import { setSessionCookies } from '@/lib/auth/sessionCookie';
import {
  GOOGLE_RETURN_TO_COOKIE,
  GOOGLE_RETURN_TO_COOKIE_DELETE,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_COOKIE_DELETE,
  isMatchingState,
} from '@/lib/auth/googleOAuthState';
import { safeReturnTo, withReturnTo } from '@/lib/auth/returnTo';
import { getClientIp } from '@/lib/getClientIp';
import { apiHandler } from '@/lib/apiHandler';
import { logError } from '@/lib/log';

// Ativado em e2e para retornar dados de mock_email/mock_name sem fetch server-side ao Google
function isGoogleAuthMocked(): boolean {
  return isMockEnabled('MOCK_GOOGLE_AUTH');
}

// Usa publicAppUrl() em vez de req.url porque atrás de proxy/túnel req.url carrega o host interno (localhost)
export const GET = apiHandler(async (req: NextRequest) => {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');

  // Cookie de state é de uso único: lê e apaga imediatamente independente do desfecho
  const cookieStore = await cookies();
  const storedState = cookieStore.get(GOOGLE_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_STATE_COOKIE_DELETE);
  const returnTo = safeReturnTo(cookieStore.get(GOOGLE_RETURN_TO_COOKIE)?.value);
  cookieStore.delete(GOOGLE_RETURN_TO_COOKIE_DELETE);
  // Preserva returnTo em falha ou cancelamento para a próxima tentativa retornar ao destino original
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
      userData.name || 'User',
      {
        ipAddress: getClientIp(req),
        userAgent: req.headers.get('user-agent'),
      },
    );

    setSessionCookies(cookieStore, { accessToken, refreshToken });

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
