import { safeReturnTo } from '@/lib/auth/returnTo';

/**
 * Where a sign-in on this page should land: the same-origin `returnTo` the
 * page was opened with, else home (auth "Login returns to the page that
 * required it"). Read from `window.location` at call time rather than
 * `useSearchParams`, so the statically rendered auth pages need no Suspense
 * boundary.
 */
export function loginReturnTo(): string {
  if (typeof window === 'undefined') return '/';
  return safeReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
}

export { withReturnTo } from '@/lib/auth/returnTo';
