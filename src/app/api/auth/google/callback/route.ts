import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/services/auth.service';
import { ConflictError } from '@/lib/errors';
import { isMockEnabled } from '@/lib/env';
import { googleTokenResponseSchema, googleUserInfoSchema } from '@/lib/auth/google-oauth.schema';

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

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=NO_CODE', req.url));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/auth/google/callback`;

  try {
    let rawUserInfo: unknown;

    if (isGoogleAuthMocked()) {
      rawUserInfo = {
        email: searchParams.get('mock_email') ?? undefined,
        name: searchParams.get('mock_name') ?? undefined,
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
        console.error('Google Token Error:', tokenData);
        return NextResponse.redirect(new URL('/login?error=GOOGLE_AUTH_FAILED', req.url));
      }

      const userResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${token.data.access_token}` },
      });

      if (!userResponse.ok) {
        return NextResponse.redirect(new URL('/login?error=GOOGLE_USER_FETCH_FAILED', req.url));
      }
      rawUserInfo = await userResponse.json();
    }

    // Real and mocked identities go through the same contract (environment-tiers D5).
    const userInfo = googleUserInfoSchema.safeParse(rawUserInfo);
    if (!userInfo.success) {
      console.error('Google userinfo fora do contrato esperado:', userInfo.error.issues.map((i) => i.path.join('.')));
      return NextResponse.redirect(new URL('/login?error=GOOGLE_USER_FETCH_FAILED', req.url));
    }
    const userData = userInfo.data;

    const { accessToken, refreshToken, isNewUser, isProfileComplete } = await AuthService.googleLoginOrRegister(
      userData.email,
      userData.name || 'User'
    );

    const cookieStore = await cookies();
    cookieStore.set('accessToken', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 // 15 mins
    });

    cookieStore.set('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 // 7 days
    });

    if (!isProfileComplete) {
      return NextResponse.redirect(new URL('/completar-perfil', req.url));
    }

    if (isNewUser) {
      return NextResponse.redirect(new URL('/?google_registered=true', req.url));
    } else {
      return NextResponse.redirect(new URL('/?google_logged_in=true', req.url));
    }

  } catch (error) {
    console.error('Google OAuth Error:', error);
    if (error instanceof ConflictError && error.code === 'OAUTH_CONFLICT') {
      return NextResponse.redirect(new URL('/login?error=OAUTH_CONFLICT', req.url));
    }
    return NextResponse.redirect(new URL('/login?error=INTERNAL_ERROR', req.url));
  }
}
