/** @jest-environment node */
const listStorefrontProducts = jest.fn();
jest.mock('@/services/products/storefront-product.service', () => ({
  listStorefrontProducts: (...a: unknown[]) => listStorefrontProducts(...a),
}));
const connection = jest.fn().mockResolvedValue(undefined);
jest.mock('next/server', () => ({ connection: () => connection() }));
jest.mock('@/features/products/pages/ProductsPage', () => ({ ProductsPage: () => null }));

import Page from './page';

describe('/produtos server page', () => {
  it('passes the cached catalog to the page as props', async () => {
    listStorefrontProducts.mockResolvedValue([{ id: 'p1', name: 'Desejo' }]);
    const el = await Page();
    expect(connection).toHaveBeenCalled();
    expect(el.props.products).toEqual([{ id: 'p1', name: 'Desejo' }]);
  });
});
