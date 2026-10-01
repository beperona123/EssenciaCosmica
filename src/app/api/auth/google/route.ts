import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { apiHandler } from '@/lib/apiHandler';
import { InfrastructureError } from '@/lib/errors';
import { GOOGLE_STATE_COOKIE, googleStateCookieOptions } from '@/lib/auth/googleOAuthState';

/**
 * Starts "Continuar com o Google" — one action that signs in, or creates the
 * account on first use (`google-sign-in-feedback` D1). A one-time `state`,
 * also stored in a short-lived cookie, binds the round trip to this browser
 * (D2, RFC 6749 §10.12). `prompt=select_account` shows Google's account
 * chooser instead of forcing the consent screen every time (D4).
 */
export const GET = apiHandler(async () => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new InfrastructureError('Google Client ID não configurado');
  }
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/auth/google/callback`;

  const state = crypto.randomBytes(32).toString('base64url');
  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_STATE_COOKIE, state, googleStateCookieOptions());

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
