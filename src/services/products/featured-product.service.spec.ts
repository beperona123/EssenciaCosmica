const mockList = jest.fn();
jest.mock('./storefront-product.service', () => ({
  listStorefrontProducts: () => mockList(),
}));

import { getFeaturedProduct } from './featured-product.service';

const item = (over: Record<string, unknown>) => ({
  id: 'p',
  name: 'Desejo',
  category: 'Blend',
  aromaNotesJson: [],
  media: { cardImage: null, cardHoverGif: null, galleryImages: [] },
  saleState: 'AVAILABLE',
  availableQuantity: 10,
  pricing: null,
  ...over,
});

// home-featured-product-hero H1/H2. Test gap: the hero's link was never asserted,
// so "/produtos/desejo" (no slug exists) shipped as the launch CTA.
describe('getFeaturedProduct', () => {
  beforeEach(() => mockList.mockReset());

  it('returns the sellable product with the same available units as the catalog', async () => {
    mockList.mockResolvedValue([item({ id: 'sold', saleState: 'OUT_OF_STOCK', availableQuantity: null }), item({ id: 'p1', availableQuantity: 7 })]);
    expect(await getFeaturedProduct()).toEqual({ id: 'p1', name: 'Desejo', saleState: 'AVAILABLE', availableQuantity: 7 });
  });

  it('returns a pre-sale product with its state', async () => {
    mockList.mockResolvedValue([item({ id: 'p2', saleState: 'PRE_SALE', availableQuantity: 30 })]);
    expect(await getFeaturedProduct()).toMatchObject({ id: 'p2', saleState: 'PRE_SALE' });
  });

  it('prefers an available product over a pre-sale one', async () => {
    mockList.mockResolvedValue([item({ id: 'pre', saleState: 'PRE_SALE' }), item({ id: 'now', saleState: 'AVAILABLE' })]);
    expect((await getFeaturedProduct())?.id).toBe('now');
  });

  it('falls back to the single product when nothing is sellable (sold-out batch)', async () => {
    mockList.mockResolvedValue([item({ id: 'only', saleState: 'OUT_OF_STOCK', availableQuantity: null })]);
    expect(await getFeaturedProduct()).toMatchObject({ id: 'only', saleState: 'OUT_OF_STOCK' });
  });

  it('returns null when nothing is sellable and there is not exactly one product', async () => {
    mockList.mockResolvedValue([]);
    expect(await getFeaturedProduct()).toBeNull();
    mockList.mockResolvedValue([item({ id: 'a', saleState: 'OUT_OF_STOCK' }), item({ id: 'b', saleState: 'OUT_OF_STOCK' })]);
    expect(await getFeaturedProduct()).toBeNull();
  });
});
