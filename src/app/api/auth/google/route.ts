import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { apiHandler } from '@/lib/apiHandler';
import { InfrastructureError } from '@/lib/errors';
import {
  GOOGLE_RETURN_TO_COOKIE,
  GOOGLE_RETURN_TO_COOKIE_DELETE,
  GOOGLE_STATE_COOKIE,
  googleStateCookieOptions,
} from '@/lib/auth/googleOAuthState';
import { safeReturnTo } from '@/lib/auth/returnTo';

/**
 * Starts "Continuar com o Google" — one action that signs in, or creates the
 * account on first use (`google-sign-in-feedback` D1). A one-time `state`,
 * also stored in a short-lived cookie, binds the round trip to this browser
 * (D2, RFC 6749 §10.12). `prompt=select_account` shows Google's account
 * chooser instead of forcing the consent screen every time (D4). A
 * `?returnTo=` is remembered for the callback (auth "Login returns to the page
 * that required it").
 */
export const GET = apiHandler(async (req: NextRequest) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new InfrastructureError('Google Client ID não configurado');
  }

  // Google returns to the configured app host, so the state cookie must be set
  // there too: a visitor on another host (www vs apex) is sent there first.
  // Only when an app URL is configured — dev and test serve on whatever port.
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (configuredAppUrl) {
    const appUrl = new URL(configuredAppUrl);
    const requestHost = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
    if (requestHost && requestHost !== appUrl.host) {
      return NextResponse.redirect(new URL('/api/auth/google', appUrl.origin));
    }
  }
  const redirectUri = `${configuredAppUrl || 'http://localhost:3000'}/api/auth/google/callback`;

  const state = crypto.randomBytes(32).toString('base64url');
  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_STATE_COOKIE, state, googleStateCookieOptions());
  // Where to land after the callback; only a same-origin path is kept.
  const returnTo = safeReturnTo(req.nextUrl?.searchParams.get('returnTo'));
  // Always overwritten or cleared, so an abandoned earlier attempt's value never lingers.
  if (returnTo !== '/') cookieStore.set(GOOGLE_RETURN_TO_COOKIE, returnTo, googleStateCookieOptions());
  else cookieStore.delete(GOOGLE_RETURN_TO_COOKIE_DELETE);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'email profile',
    prompt: 'select_account',
    state,
  });
  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});
