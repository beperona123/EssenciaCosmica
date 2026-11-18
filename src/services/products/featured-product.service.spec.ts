const mockList = jest.fn();
jest.mock('./storefront-product.service', () => ({
  listStorefrontProducts: () => mockList(),
}));

import { getFeaturedProduct } from './featured-product.service';

const item = (over: Record<string, unknown>) => ({
  id: 'p',
  slug: 'desejo',
  name: 'Desejo',
  category: 'Blend',
  aromaNotesJson: [],
  media: { cardImage: null, cardHoverGif: null, galleryImages: [] },
  saleState: 'AVAILABLE',
  availableQuantity: 10,
  pricing: null,
  ...over,
});

// home-featured-product-hero H1/H2 + product-slugs: the hero follows an explicit ordered list of slugs.
describe('getFeaturedProduct', () => {
  beforeEach(() => mockList.mockReset());

  it('Scenario: Desejo is on sale - returns the listed product with the same available units as the catalog', async () => {
    mockList.mockResolvedValue([item({ id: 'other', slug: 'outro' }), item({ id: 'p1', slug: 'desejo', availableQuantity: 7 })]);
    expect(await getFeaturedProduct(['desejo'])).toEqual({
      id: 'p1',
      slug: 'desejo',
      name: 'Desejo',
      saleState: 'AVAILABLE',
      availableQuantity: 7,
    });
  });

  it('Scenario: Featured product sold out - still returned, with its state', async () => {
    mockList.mockResolvedValue([item({ id: 'p1', slug: 'desejo', saleState: 'OUT_OF_STOCK', availableQuantity: null })]);
    expect(await getFeaturedProduct(['desejo'])).toMatchObject({ slug: 'desejo', saleState: 'OUT_OF_STOCK' });
  });

  it('returns a pre-sale product with its state', async () => {
    mockList.mockResolvedValue([item({ id: 'p2', slug: 'desejo', saleState: 'PRE_SALE', availableQuantity: 30 })]);
    expect(await getFeaturedProduct(['desejo'])).toMatchObject({ slug: 'desejo', saleState: 'PRE_SALE' });
  });

  it('walks the list in order: the first listed slug that is in the catalog wins', async () => {
    mockList.mockResolvedValue([item({ id: 'b', slug: 'segundo' }), item({ id: 'c', slug: 'terceiro' })]);
    expect((await getFeaturedProduct(['primeiro', 'terceiro', 'segundo']))?.slug).toBe('terceiro');
  });

  it('Scenario: Nothing on sale - null (the hero leads to the catalog) when no listed slug is in the catalog', async () => {
    mockList.mockResolvedValue([item({ id: 'a', slug: 'outro' })]);
    expect(await getFeaturedProduct(['desejo'])).toBeNull();
    mockList.mockResolvedValue([]);
    expect(await getFeaturedProduct(['desejo'])).toBeNull();
  });

  it('does not pick another product just because it is the only one', async () => {
    mockList.mockResolvedValue([item({ id: 'only', slug: 'unico', saleState: 'AVAILABLE' })]);
    expect(await getFeaturedProduct(['desejo'])).toBeNull();
  });
});
