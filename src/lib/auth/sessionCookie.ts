import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_SESSION_TTL_SECONDS } from '@/lib/auth/sessionConfig';

/** Lifetime of the `accessToken` cookie, in seconds (matches the JWT's 15-minute expiry). */
export const ACCESS_TOKEN_MAX_AGE = ACCESS_TOKEN_TTL_SECONDS;
/** Lifetime of the `refreshToken` cookie, in seconds (matches the `Session` row's 7-day absolute cap). */
export const REFRESH_TOKEN_MAX_AGE = REFRESH_SESSION_TTL_SECONDS;

/** Storefront cookie names. */
export const ACCESS_TOKEN_COOKIE = 'accessToken';
export const REFRESH_TOKEN_COOKIE = 'refreshToken';
export const STOREFRONT_ACCESS_TOKEN_COOKIE = 'accessToken';
export const STOREFRONT_REFRESH_TOKEN_COOKIE = 'refreshToken';
/** Non-HttpOnly boolean hint so the client skips guest `getUserAction` calls. */
export const SESSION_HINT_COOKIE = 'hasSession';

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

/**
 * Options for the non-HttpOnly `hasSession` hint cookie (`fix-home-guest-no-server-action` D1).
 * Carries no identity or token; only tells `AuthProvider` whether a storefront session may exist.
 */
export function sessionHintCookieOptions(maxAge = REFRESH_TOKEN_MAX_AGE) {
  return {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export interface SessionCookieWriter {
  set(
    name: string,
    value: string,
    options?: {
      httpOnly?: boolean;
      secure?: boolean;
      sameSite?: 'lax' | 'strict' | 'none';
      path?: string;
      maxAge?: number;
    },
  ): unknown;
}

export interface SessionCookieClearer {
  delete(name: string): unknown;
}

/**
 * Single writer for storefront session cookies (`fix-home-guest-no-server-action` D3).
 * Always emits `hasSession=1` alongside `accessToken` (and `refreshToken` when provided).
 */
export function setSessionCookies(
  cookieStore: SessionCookieWriter,
  tokens: { accessToken: string; refreshToken?: string; refreshMaxAge?: number },
): void {
  const refreshMaxAge = tokens.refreshMaxAge ?? REFRESH_TOKEN_MAX_AGE;
  cookieStore.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, sessionCookieOptions(ACCESS_TOKEN_MAX_AGE));
  if (tokens.refreshToken) {
    cookieStore.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, sessionCookieOptions(refreshMaxAge));
  }
  cookieStore.set(SESSION_HINT_COOKIE, '1', sessionHintCookieOptions(refreshMaxAge));
}

/**
 * Single clearer for storefront session cookies (`accessToken`, `refreshToken`, `hasSession`).
 * Never touches admin realm cookies.
 */
export function clearSessionCookies(cookieStore: SessionCookieClearer): void {
  cookieStore.delete(ACCESS_TOKEN_COOKIE);
  cookieStore.delete(REFRESH_TOKEN_COOKIE);
  cookieStore.delete(SESSION_HINT_COOKIE);
}

/**
 * Checks whether the `hasSession=1` hint cookie is present in `cookieHeader` or `document.cookie`.
 */
export function hasSessionHint(cookieHeader?: string): boolean {
  const source = cookieHeader ?? (typeof document === 'undefined' ? '' : document.cookie);
  if (!source) return false;
  return source.split(';').some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`);
}
