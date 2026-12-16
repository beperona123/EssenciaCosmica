import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { apiHandler } from '@/lib/apiHandler';
import { InfrastructureError } from '@/lib/errors';
import { publicAppUrl } from '@/lib/env';
import {
  GOOGLE_RETURN_TO_COOKIE,
  GOOGLE_RETURN_TO_COOKIE_DELETE,
  GOOGLE_STATE_COOKIE,
  googleStateCookieOptions,
} from '@/lib/auth/googleOAuthState';
import { safeReturnTo } from '@/lib/auth/returnTo';

// Inicia login/cadastro via Google com state de uso único em cookie (RFC 6749 §10.12) e prompt=select_account
export const GET = apiHandler(async (req: NextRequest) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new InfrastructureError('Google Client ID não configurado');
  }

  // Redireciona para o host canônico antes de gravar o cookie de state (Google retorna apenas ao host configurado)
  const configuredAppUrl = publicAppUrl();
  const appUrl = new URL(configuredAppUrl);
  const requestHost = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (requestHost && requestHost !== appUrl.host) {
    return NextResponse.redirect(new URL('/api/auth/google', appUrl.origin));
  }
  const redirectUri = `${configuredAppUrl}/api/auth/google/callback`;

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
