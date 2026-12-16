import { safeReturnTo } from '@/lib/auth/returnTo';

// Lê returnTo de window.location em vez de useSearchParams para não exigir Suspense nas páginas estáticas de auth
export function loginReturnTo(): string {
  if (typeof window === 'undefined') return '/';
  return safeReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
}
