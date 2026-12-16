const SAME_SITE = 'http://same-site.invalid';

// Resolve como o navegador via URL para bloquear open redirects (//host, /\host, tabs/quebras)
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/')) return '/';
  let url: URL;
  try {
    url = new URL(value, SAME_SITE);
  } catch {
    return '/';
  }
  if (url.origin !== SAME_SITE || url.pathname === '/completar-perfil') return '/';
  return url.pathname + url.search + url.hash;
}

// Fallback para /carrinho em fluxo de checkout quando o retorno do OAuth não trouxe returnTo
export function postSaveDestination(returnTo: string | null | undefined, isCheckoutFlow: boolean): string {
  const destination = safeReturnTo(returnTo);
  if (destination !== '/') return destination;
  return isCheckoutFlow ? '/carrinho' : '/';
}

export function withReturnTo(path: string, destination: string, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  if (destination !== '/') query.set('returnTo', destination);
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
