import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_SESSION_TTL_SECONDS } from '@/lib/auth/sessionConfig';

export const ACCESS_TOKEN_MAX_AGE = ACCESS_TOKEN_TTL_SECONDS;
export const REFRESH_TOKEN_MAX_AGE = REFRESH_SESSION_TTL_SECONDS;

export const ACCESS_TOKEN_COOKIE = 'accessToken';
export const REFRESH_TOKEN_COOKIE = 'refreshToken';
export const STOREFRONT_ACCESS_TOKEN_COOKIE = 'accessToken';
export const STOREFRONT_REFRESH_TOKEN_COOKIE = 'refreshToken';
// Hint booleano não-HttpOnly sem dados sensíveis para o AuthProvider evitar getUserAction em visitantes anônimos
export const SESSION_HINT_COOKIE = 'hasSession';

export const ADMIN_ACCESS_TOKEN_COOKIE = 'adminAccessToken';
export const ADMIN_REFRESH_TOKEN_COOKIE = 'adminRefreshToken';

// SameSite=Lax (não Strict) para preservar a sessão no retorno top-level do OAuth do Google e links externos
export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge,
  };
}

// SameSite=Strict maximiza proteção CSRF na área admin, aceitando queda para /admin/login em links externos
export function adminSessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge,
  };
}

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

export function clearSessionCookies(cookieStore: SessionCookieClearer): void {
  cookieStore.delete(ACCESS_TOKEN_COOKIE);
  cookieStore.delete(REFRESH_TOKEN_COOKIE);
  cookieStore.delete(SESSION_HINT_COOKIE);
}

export function hasSessionHint(cookieHeader?: string): boolean {
  const source = cookieHeader ?? (typeof document === 'undefined' ? '' : document.cookie);
  if (!source) return false;
  return source.split(';').some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`);
}
