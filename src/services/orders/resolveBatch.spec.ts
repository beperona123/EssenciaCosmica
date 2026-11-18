import { ConflictError } from '@/lib/errors';

const mockAll = jest.fn();
const mockProductFirst = jest.fn().mockResolvedValue({ id: 'prod-1', category: { isActive: true } });
jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Batch: { where: jest.fn(() => ({ all: mockAll })) },
        // fix-inactive-category-catalog: the resolver first checks the product's category.
        Product: { where: jest.fn(() => ({ include: () => ({ first: mockProductFirst }) })) },
      },
    },
  },
}));

import { resolveSellableBatch, selectSellablePrice } from './resolveBatch';

const batch = (over: Partial<{
  id: string;
  productId: string;
  availableQuantity: number;
  preSalePrice: string | null;
  regularPrice: string;
  status: string;
  launchDate: string | null;
}> = {}) => ({
  id: over.id ?? 'batch-1',
  productId: over.productId ?? 'prod-1',
  availableQuantity: over.availableQuantity ?? 10,
  preSalePrice: over.preSalePrice ?? null,
  regularPrice: over.regularPrice ?? '50.00',
  status: over.status ?? 'ACTIVE',
  launchDate: over.launchDate ?? null,
});

describe('resolveSellableBatch', () => {
  beforeEach(() => mockAll.mockReset());

  it('throws when every batch for the product is DRAFT', async () => {
    mockAll.mockResolvedValue([batch({ status: 'DRAFT' })]);
    await expect(resolveSellableBatch('prod-1')).rejects.toThrow(ConflictError);
  });

  it('throws when the product has no batches at all', async () => {
    mockAll.mockResolvedValue([]);
    await expect(resolveSellableBatch('prod-1')).rejects.toThrow(ConflictError);
  });

  it('prefers an ACTIVE batch over a PRE_SALE one', async () => {
    mockAll.mockResolvedValue([
      batch({ id: 'pre', status: 'PRE_SALE' }),
      batch({ id: 'active', status: 'ACTIVE' }),
    ]);
    const result = await resolveSellableBatch('prod-1');
    expect(result.id).toBe('active');
  });

  // fix-sold-out-batch-still-sells (U-08): only PRE_SALE and ACTIVE batches sell.
  // "Marcar como Esgotado" leaves the stock as it was, so a SOLD_OUT batch with
  // units used to resolve and sell. Test gap: fixtures paired SOLD_OUT with 0 units.
  it.each([0, 25])('refuses a SOLD_OUT batch as OUT_OF_STOCK (with %i units left)', async (units) => {
    mockAll.mockResolvedValue([batch({ id: 'sold-out', status: 'SOLD_OUT', availableQuantity: units })]);
    await expect(resolveSellableBatch('prod-1')).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
  });

  it('breaks ties between same-status batches by the most recent launchDate', async () => {
    mockAll.mockResolvedValue([
      batch({ id: 'older', status: 'ACTIVE', launchDate: '2026-01-01T00:00:00Z' }),
      batch({ id: 'newer', status: 'ACTIVE', launchDate: '2026-06-01T00:00:00Z' }),
    ]);
    const result = await resolveSellableBatch('prod-1');
    expect(result.id).toBe('newer');
  });

  it('takes preSalePrice when set, else regularPrice, and coerces Numeric strings', async () => {
    mockAll.mockResolvedValue([batch({ preSalePrice: '39.90', regularPrice: '59.90' })]);
    const result = await resolveSellableBatch('prod-1');
    expect(result.preSalePrice).toBe(39.90);
    expect(result.regularPrice).toBe(59.90);
  });
});

describe('selectSellablePrice', () => {
  it('PRE_SALE with a non-null preSalePrice prices at preSalePrice', () => {
    expect(selectSellablePrice({ status: 'PRE_SALE', preSalePrice: 39.9, regularPrice: 59.9 })).toBe(39.9);
  });

  it('PRE_SALE with a null preSalePrice falls back to regularPrice', () => {
    expect(selectSellablePrice({ status: 'PRE_SALE', preSalePrice: null, regularPrice: 59.9 })).toBe(59.9);
  });

  it('ACTIVE with a non-null preSalePrice still prices at regularPrice', () => {
    expect(selectSellablePrice({ status: 'ACTIVE', preSalePrice: 39.9, regularPrice: 59.9 })).toBe(59.9);
  });

  it('ACTIVE with a null preSalePrice prices at regularPrice', () => {
    expect(selectSellablePrice({ status: 'ACTIVE', preSalePrice: null, regularPrice: 59.9 })).toBe(59.9);
  });
});

describe('resolveSellableBatch — inactive category (fix-inactive-category-catalog)', () => {
  it('refuses a product whose category is inactive, before reading batches', async () => {
    mockProductFirst.mockResolvedValueOnce({ id: 'prod-1', category: { isActive: false } });
    mockAll.mockClear();
    await expect(resolveSellableBatch('prod-1')).rejects.toThrow('Este produto não está mais à venda.');
    expect(mockAll).not.toHaveBeenCalled();
  });
});

