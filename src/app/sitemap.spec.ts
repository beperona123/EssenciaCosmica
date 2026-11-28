jest.mock('next/server', () => ({ connection: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/products/storefront-product.service', () => ({ listStorefrontProducts: jest.fn() }));
jest.mock('@/lib/log', () => ({ logError: jest.fn() }));

import sitemap from './sitemap';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';
import { logError } from '@/lib/log';

const list = listStorefrontProducts as jest.Mock;

describe('sitemap', () => {
  const original = process.env.NEXT_PUBLIC_APP_URL;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://loja.example';
    jest.clearAllMocks();
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_APP_URL = original;
  });

  it('lists the static storefront pages and every product slug as absolute URLs', async () => {
    list.mockResolvedValue([{ slug: 'desejo' }, { slug: 'outro-blend' }]);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toEqual([
      'https://loja.example/',
      'https://loja.example/produtos',
      'https://loja.example/termos',
      'https://loja.example/privacidade',
      'https://loja.example/trocas-e-envio',
      'https://loja.example/produtos/desejo',
      'https://loja.example/produtos/outro-blend',
    ]);
  });

  it('keeps the static pages and logs when the product listing fails', async () => {
    list.mockRejectedValue(new Error('db down'));
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toHaveLength(5);
    expect(logError).toHaveBeenCalled();
  });
});
