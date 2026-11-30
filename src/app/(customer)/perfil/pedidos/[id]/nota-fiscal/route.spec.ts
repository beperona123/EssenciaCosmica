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

const call = (id: string, query: string) =>
  GET({ url: `http://localhost:3000/perfil/pedidos/${id}/nota-fiscal${query}` }, {
    params: Promise.resolve({ id }),
  });

// fix-nfe-email-links-expired-session: the e-mail link lands here, under /perfil, so the proxy renews the session
// (or sends to login and back) before the browser reaches the protected file route.
describe('GET /perfil/pedidos/[id]/nota-fiscal', () => {
  it.each([
    ['danfe', '/api/orders/order-1/danfe'],
    ['xml', '/api/orders/order-1/xml'],
  ])('arquivo=%s redirects to the file route', async (arquivo, path) => {
    const res = await call('order-1', `?arquivo=${arquivo}`);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe(path);
  });

  it.each([[''], ['?arquivo=etc'], ['?arquivo=../x']])('an unknown file (%s) goes to the order page', async (query) => {
    const res = await call('order-1', query);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/perfil/pedidos/order-1');
  });

  it('encodes the order id', async () => {
    const res = await call('a/b', '?arquivo=danfe');
    expect(res.headers.get('location')).toContain('/api/orders/a%2Fb/danfe');
  });
});
