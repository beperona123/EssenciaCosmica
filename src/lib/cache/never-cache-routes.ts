// Rotas com dados pessoais ou dependentes de sessão que nunca podem ir para cache compartilhado (LGPD)

export const NEVER_CACHE_PAGE_PATTERNS = [
  '/perfil',
  '/perfil/*',
  '/carrinho',
  '/completar-perfil',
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

export function isNeverCachePageRoute(pathname: string): boolean {
  return (
    pathname === '/perfil' ||
    pathname.startsWith('/perfil/') ||
    pathname === '/carrinho' ||
    pathname.startsWith('/carrinho/') ||
    pathname === '/completar-perfil' ||
    pathname.startsWith('/completar-perfil/')
  );
}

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

export function isNeverCacheRoute(pathname: string): boolean {
  return isNeverCachePageRoute(pathname) || isNeverCacheApiRoute(pathname);
}

export function setNeverCacheHeaders<T extends Headers | Response>(target: T): T {
  if ('headers' in target && typeof (target as Response).headers?.set === 'function') {
    (target as Response).headers.set('Cache-Control', 'private, no-store');
  } else if ('set' in target && typeof (target as Headers).set === 'function') {
    (target as Headers).set('Cache-Control', 'private, no-store');
  }
  return target;
}
