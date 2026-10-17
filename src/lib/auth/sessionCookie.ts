/** Lifetime of the `accessToken` cookie, in seconds (matches the JWT's 15-minute expiry). */
export const ACCESS_TOKEN_MAX_AGE = 15 * 60;
/** Lifetime of the `refreshToken` cookie, in seconds (matches the `Session` row's 7-day expiry). */
export const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60;

/** Storefront cookie names. */
export const ACCESS_TOKEN_COOKIE = 'accessToken';
export const REFRESH_TOKEN_COOKIE = 'refreshToken';
export const STOREFRONT_ACCESS_TOKEN_COOKIE = 'accessToken';
export const STOREFRONT_REFRESH_TOKEN_COOKIE = 'refreshToken';

/** Admin cookie names (admin-session-realm-tokens D1). */
export const ADMIN_ACCESS_TOKEN_COOKIE = 'adminAccessToken';
export const ADMIN_REFRESH_TOKEN_COOKIE = 'adminRefreshToken';

/**
 * Options for the buyer `accessToken`/`refreshToken` session cookies — the
 * single source for every buyer-session issuer: login, registration, refresh,
 * the Google callback and `completeProfileAction` (`google-login-session-handoff`
 * D1).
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

/**
 * Options for the admin `adminAccessToken`/`adminRefreshToken` session cookies
 * (`admin-session-realm-tokens` D1).
 *
 * `SameSite=Strict`, `Path=/`: admin navigation is in-app and CSRF protection
 * is maximized. If an admin clicks an external link to /admin, SameSite=Strict
 * drops cookies on that first top-level navigation landing them on /admin/login;
 * any subsequent in-app link or reload sends the cookies.
 */
export function adminSessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge,
  };
}
