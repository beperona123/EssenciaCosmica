import { cacheLife, cacheTag } from 'next/cache';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import {
  listStorefrontProducts,
  getStorefrontProduct,
  clearStorefrontProductTestCache,
} from './storefront-product.service';

const mockProductAll = jest.fn();
const mockMediaAll = jest.fn();
const mockMediaWhere = jest.fn();
const mockProductFirst = jest.fn();
const mockProductWhere = jest.fn();
const mockResolveSellableBatch = jest.fn();
const mockSelectSellablePrice = jest.fn();
const mockUnitsSoldByProduct = jest.fn();

jest.mock('@/lib/cache/tags', () => ({
  invalidateTags: jest.fn().mockResolvedValue(undefined),
  CACHE_TAGS: { CATALOG: 'catalog' },
}));

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          include: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          all: (...args: unknown[]) => mockProductAll(...args),
          where: (...args: unknown[]) => mockProductWhere(...args),
        },
        ProductMedia: {
          all: (...args: unknown[]) => mockMediaAll(...args),
          where: (...args: unknown[]) => mockMediaWhere(...args),
        },
      },
    },
  },
}));

jest.mock('./product-sales.service', () => ({
  unitsSoldByProduct: (...args: unknown[]) => mockUnitsSoldByProduct(...args),
}));

jest.mock('@/services/orders/resolveBatch', () => ({
  resolveSellableBatch: (...args: unknown[]) => mockResolveSellableBatch(...args),
  selectSellablePrice: (...args: unknown[]) => mockSelectSellablePrice(...args),
}));

describe('storefront-product.service (cached reads)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearStorefrontProductTestCache();
    mockProductWhere.mockReturnValue({
      include: jest.fn().mockReturnValue({ first: (...args: unknown[]) => mockProductFirst(...args) }),
    });

    mockProductAll.mockResolvedValue([
      {
        id: 'prod-1',
        slug: 'oleo-essencial-cosmico',
        name: 'Óleo Essencial Cósmico',
        category: { name: 'Óleo' },
        createdAt: new Date(),
        aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante' }],
      },
    ]);
    mockMediaAll.mockResolvedValue([
      {
        id: 'media-1',
        productId: 'prod-1',
        url: 'https://cdn.example.com/photo.jpg',
        mediaType: 'CATALOG_PHOTO',
        displayOrder: 1,
      },
    ]);
    mockResolveSellableBatch.mockResolvedValue({
      id: 'batch-1',
      status: 'ACTIVE',
      availableQuantity: 42,
      regularPrice: 120,
    });
    mockSelectSellablePrice.mockReturnValue(120);
    mockUnitsSoldByProduct.mockResolvedValue(new Map());
  });

  describe('listStorefrontProducts', () => {
    const productRow = (id: string, name: string) => ({
      id,
      name,
      category: { name: 'Óleo' },
      createdAt: new Date(),
      aromaNotesJson: [],
    });

    it('Scenario: Best seller first, unavailable last - the list leaves the service in browse order', async () => {
      mockProductAll.mockResolvedValue([
        productRow('sold-out', 'Aaa esgotado'),
        productRow('few', 'Bbb pouco vendido'),
        productRow('many', 'Ccc campeão'),
      ]);
      mockMediaAll.mockResolvedValue([]);
      mockUnitsSoldByProduct.mockResolvedValue(
        new Map([
          ['sold-out', 50],
          ['few', 1],
          ['many', 7],
        ]),
      );
      mockResolveSellableBatch.mockImplementation(async (id: string) =>
        id === 'sold-out'
          ? { id: 'b', status: 'SOLD_OUT', availableQuantity: 0, regularPrice: 120 }
          : { id: 'b', status: 'ACTIVE', availableQuantity: 5, regularPrice: 120 },
      );

      const list = await listStorefrontProducts();

      expect(list.map((p) => p.id)).toEqual(['many', 'few', 'sold-out']);
    });

    it('Scenario: an ACTIVE batch with zero units is OUT_OF_STOCK, never AVAILABLE (fix-order-zero-stock-marks-sold-out)', async () => {
      mockResolveSellableBatch.mockResolvedValue({ id: 'b', status: 'ACTIVE', availableQuantity: 0, regularPrice: 120, preSalePrice: null });

      const [first] = await listStorefrontProducts();

      expect(first).toMatchObject({ saleState: 'OUT_OF_STOCK', availableQuantity: null, pricing: null });
    });

    it('Scenario: No sales number reaches the buyer - no item carries a units-sold figure', async () => {
      mockUnitsSoldByProduct.mockResolvedValue(new Map([['prod-1', 9]]));

      const [first] = await listStorefrontProducts();

      expect(JSON.stringify(first)).not.toMatch(/sold|units/i);
      expect(Object.keys(first).sort()).toEqual(
        ['aromaNotesJson', 'availableQuantity', 'category', 'id', 'media', 'name', 'pricing', 'saleState', 'slug'].sort(),
      );
    });

    it('Scenario: every list item carries its slug, for building /produtos/<slug> links', async () => {
      const list = await listStorefrontProducts();

      expect(list[0]).toMatchObject({ id: 'prod-1', slug: 'oleo-essencial-cosmico' });
    });

    it('sets cache tags and cacheLife profile', async () => {
      await listStorefrontProducts();

      expect(cacheLife).toHaveBeenCalledWith('storefront');
      expect(cacheTag).toHaveBeenCalledWith('catalog');
    });

    it('Scenario: Many visitors browse an unchanged catalog - two consecutive calls run the catalog query once', async () => {
      const firstCall = await listStorefrontProducts();
      expect(firstCall).toHaveLength(1);
      expect(firstCall[0].id).toBe('prod-1');
      expect(mockProductAll).toHaveBeenCalledTimes(1);

      // Second consecutive read: unchanged catalog
      const secondCall = await listStorefrontProducts();
      expect(secondCall).toHaveLength(1);
      expect(secondCall[0].id).toBe('prod-1');
      // Must not query database again
      expect(mockProductAll).toHaveBeenCalledTimes(1);
    });

    it('queries database again after invalidateCatalog is called', async () => {
      await listStorefrontProducts();
      expect(mockProductAll).toHaveBeenCalledTimes(1);

      await invalidateCatalog('prod-1');

      await listStorefrontProducts();
      expect(mockProductAll).toHaveBeenCalledTimes(2);
    });
  });

  describe('getStorefrontProduct', () => {
    beforeEach(() => {
      mockProductFirst.mockResolvedValue({
        id: 'prod-1',
        slug: 'oleo-essencial-cosmico',
        name: 'Óleo Essencial Cósmico',
        category: { name: 'Óleo' },
        description: 'Descrição completa',
        volume: '10ml',
        netWeight: '9g',
        ritualGuidance: 'Guia',
        ingredients: 'Ingredientes',
        compositionInci: 'INCI',
        precautions: 'Cuidados',
        ritualPrePhrase: 'Pre',
        ritualPhrase: 'Phrase',
        ritualComplementaryText: 'Comp',
        aromaNotesJson: [],
      });
      mockMediaWhere.mockReturnValue({
        all: jest.fn().mockResolvedValue([]),
      });
    });

    it('sets cache tags with product id and cacheLife profile', async () => {
      const result = await getStorefrontProduct('prod-1');

      expect(result).not.toBeNull();
      expect(result?.id).toBe('prod-1');
      expect(cacheLife).toHaveBeenCalledWith('storefront');
      expect(cacheTag).toHaveBeenCalledWith('catalog', 'product:prod-1');
    });

    it('Scenario: reads by slug - a non-UUID reference is looked up by slug and the detail carries it', async () => {
      const result = await getStorefrontProduct('oleo-essencial-cosmico');

      expect(mockProductWhere).toHaveBeenCalledWith({ slug: 'oleo-essencial-cosmico' });
      expect(result).toMatchObject({ id: 'prod-1', slug: 'oleo-essencial-cosmico' });
    });

    it('Scenario: legacy link - a UUID-shaped reference is looked up by id', async () => {
      const uuid = '123e4567-e89b-12d3-a456-426614174000';
      await getStorefrontProduct(uuid);

      expect(mockProductWhere).toHaveBeenCalledWith({ id: uuid });
    });

    it('Scenario: unknown reference - returns null', async () => {
      mockProductFirst.mockResolvedValue(null);

      expect(await getStorefrontProduct('nope')).toBeNull();
    });
  });
});
