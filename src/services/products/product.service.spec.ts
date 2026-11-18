import { ConflictError, NotFoundError } from '@/lib/errors';

const mockFirst = jest.fn();
const mockDelete = jest.fn();
const mockWhere = jest.fn(() => ({ first: mockFirst, delete: mockDelete }));
const mockAll = jest.fn();
const mockGetStoreConfig = jest.fn();
const mockInvalidateCatalog = jest.fn();
const mockBatchFirst = jest.fn();
const mockOrderItemFirst = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: {
          where: mockWhere,
          all: mockAll,
        },
        Batch: { where: () => ({ first: mockBatchFirst }) },
        OrderItem: { where: () => ({ first: mockOrderItemFirst }) },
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

import { deleteProduct } from './product.service';

describe('deleteProduct', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWhere.mockReturnValue({ first: mockFirst, delete: mockDelete });
    mockBatchFirst.mockResolvedValue(null);
    mockOrderItemFirst.mockResolvedValue(null);
  });

  // admin-layout-legibility D1: the FKs from Batch and OrderItem are Restrict, so
  // deleting such a product raised a raw 500. Test gap: no fixture had a batch.
  it.each([
    ['a batch', () => mockBatchFirst.mockResolvedValue({ id: 'b1' })],
    ['an order item', () => mockOrderItemFirst.mockResolvedValue({ id: 'oi1' })],
  ])('refuses with a pt-BR 409 when the product has %s, and deletes nothing', async (_label, arrange) => {
    mockFirst.mockResolvedValue({ id: 'prod-1' });
    mockGetStoreConfig.mockResolvedValue({ isLaunched: false });
    arrange();

    const attempt = deleteProduct('prod-1');
    await expect(attempt).rejects.toThrow(ConflictError);
    await expect(attempt).rejects.toThrow('Este produto já tem lotes ou pedidos e não pode ser excluído.');
    expect(mockDelete).not.toHaveBeenCalled();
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
