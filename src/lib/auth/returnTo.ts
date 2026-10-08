/** Any fixed origin: only used to resolve relative paths and compare origins. */
const SAME_SITE = 'http://same-site.invalid';

/**
 * Where to send a buyer after `/completar-perfil` saves: the same-origin path
 * that sent them there, else `/` (`complete-profile-page-redesign` D3). The
 * value is resolved the way the browser will resolve it — so `//host`,
 * `/\host` and a tab or newline hidden after the slash (which URL parsing
 * strips) all land off-site and fall back to `/`. It can't become an open
 * redirect.
 */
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

/**
 * The post-save destination: a safe `returnTo`, else the cart while a checkout
 * is in progress (a buyer who signed up with Google from the cart arrives
 * without one — the OAuth round trip doesn't carry it), else home.
 */
export function postSaveDestination(returnTo: string | null | undefined, isCheckoutFlow: boolean): string {
  const destination = safeReturnTo(returnTo);
  if (destination !== '/') return destination;
  return isCheckoutFlow ? '/carrinho' : '/';
}

/**
 * `path` with `params` and `destination` as `returnTo` in its query; `returnTo`
 * is left out when it is just home (auth "Login returns to the page that
 * required it").
 */
export function withReturnTo(path: string, destination: string, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  if (destination !== '/') query.set('returnTo', destination);
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
