/**
 * `personal-data-cache-policy` — OpenSpec: personal and session-bound responses
 * are never cacheable by any shared cache (CDN or server), and the set of such
 * routes is explicit and tested.
 *
 * Guarantees that responses carrying a customer's personal data, or depending on
 * their session, are never stored by a shared cache (CloudFront, edge, or server-side)
 * and so can never be served to another visitor, satisfying LGPD requirements.
 */

export const NEVER_CACHE_PAGE_PATTERNS = [
  '/perfil',
  '/perfil/*',
  '/carrinho',
  '/completar-perfil',
  '/pedido/*',
] as const;

export const NEVER_CACHE_API_PATTERNS = [
  '/api/orders',
  '/api/orders/*',
  '/api/cart/*',
  '/api/auth/*',
] as const;

export const NEVER_CACHE_SERVER_ACTIONS = [
  'getUserAction',
  'getProfileAction',
  'updatePersonalDataAction',
  'changePasswordAction',
  'completeProfileAction',
  'getUserAddressesAction',
  'createAddressAction',
  'updateAddressAction',
  'deleteAddressAction',
] as const;

export const NEVER_CACHE_ROUTES = [
  ...NEVER_CACHE_PAGE_PATTERNS,
  ...NEVER_CACHE_API_PATTERNS,
] as const;

/**
 * Checks whether a page pathname represents a personal / session-bound page.
 */
export function isNeverCachePageRoute(pathname: string): boolean {
  return (
    pathname === '/perfil' ||
    pathname.startsWith('/perfil/') ||
    pathname === '/carrinho' ||
    pathname.startsWith('/carrinho/') ||
    pathname === '/completar-perfil' ||
    pathname.startsWith('/completar-perfil/') ||
    pathname === '/pedido' ||
    pathname.startsWith('/pedido/')
  );
}

/**
 * Checks whether an API pathname represents a personal / session-bound route handler.
 */
export function isNeverCacheApiRoute(pathname: string): boolean {
  return (
    pathname === '/api/orders' ||
    pathname.startsWith('/api/orders/') ||
    pathname === '/api/cart' ||
    pathname.startsWith('/api/cart/') ||
    pathname === '/api/auth' ||
    pathname.startsWith('/api/auth/')
  );
}

/**
 * Checks whether a pathname is in the never-cache bypass list (pages or API).
 */
export function isNeverCacheRoute(pathname: string): boolean {
  return isNeverCachePageRoute(pathname) || isNeverCacheApiRoute(pathname);
}

/**
 * Sets `Cache-Control: private, no-store` on an outgoing response or headers object.
 */
export function setNeverCacheHeaders<T extends Headers | Response>(target: T): T {
  if ('headers' in target && typeof (target as Response).headers?.set === 'function') {
    (target as Response).headers.set('Cache-Control', 'private, no-store');
  } else if ('set' in target && typeof (target as Headers).set === 'function') {
    (target as Headers).set('Cache-Control', 'private, no-store');
  }
  return target;
}
