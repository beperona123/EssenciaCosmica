/**
 * @jest-environment node
 */
jest.mock('next/server', () => ({
  NextResponse: {
    redirect: (url: URL, status: number) => ({
      status,
      headers: { get: (name: string) => (name === 'location' ? url.toString() : null) },
    }),
  },
}));

import { GET } from './route';

const ORDER = '14d8a754-92ad-4067-9828-c7e2216660ce';
beforeEach(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://loja.example';
});

const call = (id: string, query: string) =>
  GET({ url: `http://internal-host:8080/perfil/pedidos/${id}/nota-fiscal${query}` }, {
    params: Promise.resolve({ id }),
  });

// fix-nfe-email-links-expired-session: the e-mail link lands here, under /perfil, so the proxy renews the session
// (or sends to login and back) before the browser reaches the protected file route.
describe('GET /perfil/pedidos/[id]/nota-fiscal', () => {
  it.each([
    ['danfe', `/api/orders/${ORDER}/danfe`],
    ['xml', `/api/orders/${ORDER}/xml`],
  ])('arquivo=%s redirects to the file route', async (arquivo, path) => {
    const res = await call(ORDER, `?arquivo=${arquivo}`);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe(path);
  });

  it.each([[''], ['?arquivo=etc'], ['?arquivo=../x']])('an unknown file (%s) goes to the order page', async (query) => {
    const res = await call(ORDER, query);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe(`/perfil/pedidos/${ORDER}`);
  });

  // Behind Cloudflare/Railway req.url carries the internal host; the buyer must land on the public store.
  it('redirects on the public store origin, not the request host', async () => {
    const res = await call(ORDER, '?arquivo=danfe');
    expect(new URL(res.headers.get('location') ?? '').origin).toBe('https://loja.example');
  });

  it.each([['..'], ['a/b'], ['not-an-order']])('an id that is not an order id (%s) goes to the order list', async (id) => {
    const res = await call(id, '?arquivo=danfe');
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/perfil/pedidos');
  });
});
