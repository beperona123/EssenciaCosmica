import { loginReturnTo, withReturnTo } from './loginReturnTo';

/** auth "Login returns to the page that required it". */
describe('loginReturnTo', () => {
  const at = (search: string) => window.history.replaceState(null, '', `/login${search}`);

  afterEach(() => at(''));

  it('is the same-origin path the login page was opened with', () => {
    at(`?returnTo=${encodeURIComponent('/perfil/pedidos/order-1?x=1')}`);
    expect(loginReturnTo()).toBe('/perfil/pedidos/order-1?x=1');
  });

  it('falls back to home without one, or for a foreign value', () => {
    at('');
    expect(loginReturnTo()).toBe('/');
    at(`?returnTo=${encodeURIComponent('//evil.test/')}`);
    expect(loginReturnTo()).toBe('/');
    at(`?returnTo=${encodeURIComponent('https://evil.test/')}`);
    expect(loginReturnTo()).toBe('/');
  });
});

describe('withReturnTo', () => {
  it('appends a non-home destination, encoded', () => {
    expect(withReturnTo('/cadastro', '/perfil/pedidos/order-1')).toBe(`/cadastro?returnTo=${encodeURIComponent('/perfil/pedidos/order-1')}`);
  });

  it('leaves the path alone for home', () => {
    expect(withReturnTo('/cadastro', '/')).toBe('/cadastro');
  });
});
