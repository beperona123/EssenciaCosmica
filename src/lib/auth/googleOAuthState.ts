import crypto from 'crypto';

export const GOOGLE_STATE_COOKIE = 'googleOAuthState';

// Escopo restrito às rotas do Google com SameSite=Lax para sobreviver ao retorno top-level do OAuth
const GOOGLE_STATE_PATH = '/api/auth/google';

export function googleStateCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: 10 * 60,
    path: GOOGLE_STATE_PATH,
  };
}

export const GOOGLE_STATE_COOKIE_DELETE = { name: GOOGLE_STATE_COOKIE, path: GOOGLE_STATE_PATH };

// Separado do cookie de state para manter o vínculo CSRF como nonce aleatório puro
export const GOOGLE_RETURN_TO_COOKIE = 'googleOAuthReturnTo';

export const GOOGLE_RETURN_TO_COOKIE_DELETE = { name: GOOGLE_RETURN_TO_COOKIE, path: GOOGLE_STATE_PATH };

export function isMatchingState(returned: string | null, stored: string | undefined): boolean {
  if (!returned || !stored) return false;
  const a = Buffer.from(returned);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
