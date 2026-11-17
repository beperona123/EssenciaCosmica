import { ConflictError, NotFoundError } from '@/lib/errors';

const mockFirst = jest.fn();
const mockDelete = jest.fn();
const mockWhere = jest.fn(() => ({ first: mockFirst, delete: mockDelete }));
const mockAll = jest.fn();
const mockGetStoreConfig = jest.fn();
const mockInvalidateCatalog = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: mockWhere,
          all: mockAll,
        },
      },
    },
  },
}));

jest.mock('@/services/config/store-config.service', () => ({
  get: () => mockGetStoreConfig(),
}));

jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

import { deleteProduct, productExists } from './product.service';

describe('productExists', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWhere.mockReturnValue({ first: mockFirst, delete: mockDelete });
  });

  it('returns true when a matching Product row exists', async () => {
    mockFirst.mockResolvedValue({ id: 'prod-1' });
    await expect(productExists('prod-1')).resolves.toBe(true);
    expect(mockWhere).toHaveBeenCalledWith({ id: 'prod-1' });
  });

  it('returns false when no matching Product row exists', async () => {
    mockFirst.mockResolvedValue(null);
    await expect(productExists('missing')).resolves.toBe(false);
    expect(mockWhere).toHaveBeenCalledWith({ id: 'missing' });
  });
});

describe('deleteProduct', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWhere.mockReturnValue({ first: mockFirst, delete: mockDelete });
  });

  it('throws NotFoundError when product does not exist', async () => {
    mockFirst.mockResolvedValue(null);

    await expect(deleteProduct('nonexistent')).rejects.toThrow(NotFoundError);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('rejects deletion with ConflictError when store is launched and only 1 product exists', async () => {
    const product = { id: 'prod-1', name: 'Único Produto' };
    mockFirst.mockResolvedValue(product);
    mockGetStoreConfig.mockResolvedValue({ isLaunched: true });
    mockAll.mockResolvedValue([product]);

    await expect(deleteProduct('prod-1')).rejects.toThrow(ConflictError);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('deletes the product when store is launched but other products exist', async () => {
    const product1 = { id: 'prod-1', name: 'Produto 1' };
    const product2 = { id: 'prod-2', name: 'Produto 2' };
    mockFirst.mockResolvedValue(product1);
    mockGetStoreConfig.mockResolvedValue({ isLaunched: true });
    mockAll.mockResolvedValue([product1, product2]);
    mockDelete.mockResolvedValue(undefined);

    await deleteProduct('prod-1');

    expect(mockWhere).toHaveBeenCalledWith({ id: 'prod-1' });
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
  });

  it('deletes the last product when store is not yet launched', async () => {
    const product = { id: 'prod-1', name: 'Único Produto' };
    mockFirst.mockResolvedValue(product);
    mockGetStoreConfig.mockResolvedValue({ isLaunched: false });
    mockDelete.mockResolvedValue(undefined);

    await deleteProduct('prod-1');

    expect(mockWhere).toHaveBeenCalledWith({ id: 'prod-1' });
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith('prod-1');
  });
});
