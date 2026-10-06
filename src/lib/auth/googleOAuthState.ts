import crypto from 'crypto';

/** Cookie holding the one-time OAuth `state` of an in-flight Google round trip (`google-sign-in-feedback` D2). */
export const GOOGLE_STATE_COOKIE = 'googleOAuthState';

/** Scoped to the two Google routes; Lax so it survives the top-level return from Google. */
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

/** What `cookies().delete` needs to remove the state cookie (name and path must match). */
export const GOOGLE_STATE_COOKIE_DELETE = { name: GOOGLE_STATE_COOKIE, path: GOOGLE_STATE_PATH };

/**
 * Cookie holding the same-origin page a Google sign-in should return to
 * (auth "Login returns to the page that required it"). Kept apart from the
 * `state` cookie so the CSRF binding stays a random nonce; same scope and
 * lifetime (`profile-routes-and-order-payment` D4).
 */
export const GOOGLE_RETURN_TO_COOKIE = 'googleOAuthReturnTo';

/** What `cookies().delete` needs to remove the returnTo cookie. */
export const GOOGLE_RETURN_TO_COOKIE_DELETE = { name: GOOGLE_RETURN_TO_COOKIE, path: GOOGLE_STATE_PATH };

/** Constant-time comparison of the returned `state` with the one this browser stored. */
export function isMatchingState(returned: string | null, stored: string | undefined): boolean {
  if (!returned || !stored) return false;
  const a = Buffer.from(returned);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
