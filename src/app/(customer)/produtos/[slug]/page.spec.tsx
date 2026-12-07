/** @jest-environment node */
import { Suspense } from 'react';
const getStorefrontProduct = jest.fn();
const listStorefrontProducts = jest.fn();
jest.mock('@/services/products/storefront-product.service', () => ({
  getStorefrontProduct: (...a: unknown[]) => getStorefrontProduct(...a),
  listStorefrontProducts: (...a: unknown[]) => listStorefrontProducts(...a),
}));
const connection = jest.fn().mockResolvedValue(undefined);
jest.mock('next/server', () => ({ connection: () => connection() }));
const publicAppUrl = jest.fn();
jest.mock('@/lib/env', () => ({ publicAppUrl: () => publicAppUrl() }));
jest.mock('@/features/products/pages/ProductNotFound', () => ({ ProductNotFound: () => null }));
jest.mock('@/features/products/pages/ProductDetailPage', () => ({ ProductDetailPage: () => null }));

import Page, { generateMetadata } from './page';
import { ProductNotFound } from '@/features/products/pages/ProductNotFound';
import { ProductDetailSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

const detail = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  slug: 'desejo',
  name: 'Desejo',
  description: 'Um blend para atrair o desejo.',
  media: { cardImage: 'card.jpg', cardHoverGif: null, galleryImages: ['g1.jpg', 'g2.jpg'] },
  ...over,
});
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

async function renderContent(slug: string) {
  const shell = Page(params(slug));
  const Content = shell.props.children.type;
  return Content(shell.props.children.props);
}

beforeEach(() => {
  jest.clearAllMocks();
  publicAppUrl.mockReturnValue('https://essenciacosmica.example');
});

describe('/produtos/[slug] server page', () => {
  it('streams params and runtime data access inside a <Suspense> boundary', () => {
    const reqParams = params('desejo');
    const el = Page(reqParams);
    expect(el.type).toBe(Suspense);
    expect(el.props.fallback.type).toBe(ProductDetailSkeleton);
    expect(el.props.children.props.params).toBe(reqParams.params);
    expect(getStorefrontProduct).not.toHaveBeenCalled();
  });

  it('renders the product read from the cached catalog inside Suspense', async () => {
    getStorefrontProduct.mockResolvedValue(detail());
    const el = await renderContent('desejo');
    expect(connection).toHaveBeenCalled();
    expect(getStorefrontProduct).toHaveBeenCalledWith('desejo');
    const [ld, pageEl] = el.props.children;
    expect(pageEl.props.product.name).toBe('Desejo');
    expect(ld.props.type).toBe('application/ld+json');
    expect(JSON.parse(ld.props.dangerouslySetInnerHTML.__html)).toMatchObject({
      '@type': 'Product',
      url: 'https://essenciacosmica.example/produtos/desejo',
    });
  });

  it('renders the not-found state for an unknown slug (the proxy sets the 404 status)', async () => {
    getStorefrontProduct.mockResolvedValue(null);
    const el = await renderContent('nope');
    expect(el.type).toBe(ProductNotFound);
  });

  it('renders the not-found state without querying or caching when the slug contains a NUL byte', async () => {
    const el = await renderContent('a\0b');
    expect(el.type).toBe(ProductNotFound);
    expect(getStorefrontProduct).not.toHaveBeenCalled();
  });
});

describe('/produtos/[slug] generateMetadata', () => {
  it('derives title, description and Open Graph image from the product', async () => {
    getStorefrontProduct.mockResolvedValue(detail());
    const md = await generateMetadata(params('p1'));
    expect(md.title).toContain('Desejo');
    expect(md.description).toBe('Um blend para atrair o desejo.');
    expect(md.openGraph?.images).toEqual([{ url: 'g1.jpg' }]);
  });

  it('falls back to the card image, and omits the image when there is no media', async () => {
    getStorefrontProduct.mockResolvedValue(
      detail({ media: { cardImage: 'card.jpg', cardHoverGif: null, galleryImages: [] } }),
    );
    expect((await generateMetadata(params('p1'))).openGraph?.images).toEqual([{ url: 'card.jpg' }]);

    getStorefrontProduct.mockResolvedValue(
      detail({ media: { cardImage: null, cardHoverGif: null, galleryImages: [] } }),
    );
    expect((await generateMetadata(params('p1'))).openGraph?.images).toBeUndefined();
  });

  it('Scenario: canonical - the metadata points at the slug URL, even when opened by a legacy id', async () => {
    getStorefrontProduct.mockResolvedValue(detail());
    const md = await generateMetadata(params('p1'));
    expect(md.alternates?.canonical).toBe('https://essenciacosmica.example/produtos/desejo');
  });

  it('omits the canonical instead of throwing when the public app URL is not configured', async () => {
    publicAppUrl.mockImplementation(() => {
      throw new Error('NEXT_PUBLIC_APP_URL: obrigatório');
    });
    getStorefrontProduct.mockResolvedValue(detail());
    const md = await generateMetadata(params('desejo'));
    expect(md.title).toContain('Desejo');
    expect(md.alternates).toBeUndefined();
  });

  it('returns generic metadata for an unknown slug instead of throwing', async () => {
    getStorefrontProduct.mockResolvedValue(null);
    const md = await generateMetadata(params('nope'));
    expect(md.title).toContain('Produto não encontrado');
  });

  it('returns generic metadata without querying or caching when the slug contains a NUL byte', async () => {
    const md = await generateMetadata(params('a\0b'));
    expect(md.title).toContain('Produto não encontrado');
    expect(getStorefrontProduct).not.toHaveBeenCalled();
  });
});
