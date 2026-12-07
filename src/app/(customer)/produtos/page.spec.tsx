/** @jest-environment node */
import { Suspense } from 'react';
const listStorefrontProducts = jest.fn();
jest.mock('@/services/products/storefront-product.service', () => ({
  listStorefrontProducts: (...a: unknown[]) => listStorefrontProducts(...a),
}));
const connection = jest.fn().mockResolvedValue(undefined);
jest.mock('next/server', () => ({ connection: () => connection() }));
jest.mock('@/features/products/pages/ProductsPage', () => ({ ProductsPage: () => null }));

import Page from './page';
import { ProductsPageSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

async function renderContent() {
  const shell = Page();
  const Content = shell.props.children.type;
  return Content(shell.props.children.props);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('/produtos server page', () => {
  it('streams connection() and runtime catalog read inside a <Suspense> boundary', () => {
    const el = Page();
    expect(el.type).toBe(Suspense);
    expect(el.props.fallback.type).toBe(ProductsPageSkeleton);
    expect(connection).not.toHaveBeenCalled();
    expect(listStorefrontProducts).not.toHaveBeenCalled();
  });

  it('passes the cached catalog to the page as props inside Suspense', async () => {
    listStorefrontProducts.mockResolvedValue([{ id: 'p1', name: 'Desejo' }]);
    const el = await renderContent();
    expect(connection).toHaveBeenCalled();
    expect(el.props.products).toEqual([{ id: 'p1', name: 'Desejo' }]);
  });
});
