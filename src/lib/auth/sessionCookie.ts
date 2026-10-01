/** Lifetime of the `accessToken` cookie, in seconds (matches the JWT's 15-minute expiry). */
export const ACCESS_TOKEN_MAX_AGE = 15 * 60;
/** Lifetime of the `refreshToken` cookie, in seconds (matches the `Session` row's 7-day expiry). */
export const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60;

/**
 * Options for the buyer `accessToken`/`refreshToken` session cookies — the
 * single source for every buyer-session issuer: login, registration, refresh,
 * the Google callback and `completeProfileAction` (`google-login-session-handoff`
 * D1). The admin MFA route (`/api/admin/auth/verify-otp`) still sets its own
 * (already Lax) options; moving it here is a follow-up.
 *
 * `SameSite=Lax`, not `Strict`: a top-level navigation arriving from another
 * site — the redirect chain back from Google's OAuth screen, an external link —
 * must carry the session, or a signed-in buyer is bounced to `/login`. Lax
 * still withholds the cookies from cross-site POSTs, subresources and iframes;
 * no GET in this app changes state, and Server Actions also check `Origin`.
 */
export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge,
  };
}
