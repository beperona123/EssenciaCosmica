const mockAll = jest.fn();
const mockWhere = jest.fn();
const mockCreate = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: { orm: { public: { Product: { where: (...a: unknown[]) => mockWhere(...a), create: (...a: unknown[]) => mockCreate(...a) } } } },
}));

import { createProductWithUniqueSlug } from './productSlug.service';

const base = { id: 'p1', name: 'Óleo Desejo' } as never;

function uniqueViolation() {
  return Object.assign(new Error('dup'), { sqlState: '23505', constraint: 'Product_slug_key' });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWhere.mockReturnValue({ all: mockAll });
  mockAll.mockResolvedValue([]);
  mockCreate.mockImplementation(async (row: object) => row);
});

describe('createProductWithUniqueSlug', () => {
  it('creates with the slug of the name when it is free', async () => {
    const product = await createProductWithUniqueSlug(base);
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', slug: 'oleo-desejo' }));
    expect(product).toMatchObject({ slug: 'oleo-desejo' });
  });

  it('suffixes -2 when the slug is taken', async () => {
    mockAll.mockResolvedValue([{ slug: 'oleo-desejo' }]);
    await createProductWithUniqueSlug(base);
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ slug: 'oleo-desejo-2' }));
  });

  it('retries with a fresh read when a concurrent create wins the slug', async () => {
    mockCreate.mockRejectedValueOnce(uniqueViolation());
    mockAll.mockResolvedValueOnce([]).mockResolvedValueOnce([{ slug: 'oleo-desejo' }]);
    await createProductWithUniqueSlug(base);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenLastCalledWith(expect.objectContaining({ slug: 'oleo-desejo-2' }));
  });

  it('gives up with the original error after repeated collisions', async () => {
    mockCreate.mockRejectedValue(uniqueViolation());
    await expect(createProductWithUniqueSlug(base)).rejects.toMatchObject({ sqlState: '23505' });
    expect(mockCreate).toHaveBeenCalledTimes(3);
  });

  it('does not retry other errors', async () => {
    mockCreate.mockRejectedValueOnce(new Error('boom'));
    await expect(createProductWithUniqueSlug(base)).rejects.toThrow('boom');
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});
