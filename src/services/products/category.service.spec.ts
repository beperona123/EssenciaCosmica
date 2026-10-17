const mockWhere = jest.fn();
const mockOrderBy = jest.fn();
const mockCreate = jest.fn();

/** Rows the locked `SELECT id FROM "Category" WHERE "isActive" FOR UPDATE` yields inside the deactivation transaction. */
let lockedActiveIds: string[] = [];
const mockTxUpdate = jest.fn();
const mockTransaction = jest.fn();
const mockInvalidateCatalog = jest.fn().mockResolvedValue(undefined);

jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

jest.mock('@/prisma/db', () => {
  const plan = { returnsRow: () => ({ build: () => ({}) }) };
  return {
    db: {
      orm: {
        public: {
          Category: {
            where: mockWhere,
            orderBy: mockOrderBy,
            create: mockCreate,
          },
        },
      },
      raw: { sql: () => plan },
      transaction: mockTransaction,
    },
  };
});

import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import {
  assertActiveCategory,
  createCategory,
  listActiveCategories,
  listCategories,
  updateCategory,
} from './category.service';

const OLEO = { id: 'cat-oleo', name: 'Óleo', isActive: true, sortOrder: 0 };
const BLEND = { id: 'cat-blend', name: 'Blend', isActive: true, sortOrder: 1 };
const KIT_INACTIVE = { id: 'cat-kit', name: 'Kit', isActive: false, sortOrder: 2 };

/**
 * `db.orm.public.Category.where(...)` returns a chainable collection; each test
 * programs what `.first()` / `.all()` / `.update()` resolve to, in call order.
 */
const mockFirst = jest.fn();
const mockAll = jest.fn();
const mockUpdate = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockWhere.mockReturnValue({ first: mockFirst, all: mockAll, update: mockUpdate, orderBy: mockOrderBy });
  mockOrderBy.mockReturnValue({ all: mockAll });
  lockedActiveIds = [];
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({
      query: async function* () {
        for (const id of lockedActiveIds) yield { id };
      },
      orm: { public: { Category: { where: () => ({ update: mockTxUpdate }) } } },
    }),
  );
});

describe('listCategories', () => {
  it('returns every category, active and inactive', async () => {
    mockAll.mockResolvedValueOnce([OLEO, BLEND, KIT_INACTIVE]);

    const result = await listCategories();

    expect(result).toEqual([OLEO, BLEND, KIT_INACTIVE]);
    expect(mockWhere).not.toHaveBeenCalled();
  });
});

describe('listActiveCategories', () => {
  it('filters to active categories only', async () => {
    mockAll.mockResolvedValueOnce([OLEO, BLEND]);

    const result = await listActiveCategories();

    expect(mockWhere).toHaveBeenCalledWith({ isActive: true });
    expect(result).toEqual([OLEO, BLEND]);
  });
});

describe('createCategory', () => {
  it('creates an active category when the name is unused', async () => {
    mockFirst.mockResolvedValueOnce(null); // no existing row with that name
    mockCreate.mockResolvedValueOnce({ ...OLEO });

    const result = await createCategory({ name: 'Óleo' });

    expect(result).toEqual({ ok: true, value: OLEO });
    expect(mockWhere).toHaveBeenCalledWith({ name: 'Óleo' });
    expect(mockCreate.mock.calls[0][0]).toEqual(
      expect.objectContaining({ name: 'Óleo', isActive: true, sortOrder: 0, id: expect.any(String) }),
    );
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith();
  });

  it('rejects a duplicate name with ConflictError and creates nothing', async () => {
    mockFirst.mockResolvedValueOnce(OLEO);

    const result = await createCategory({ name: 'Óleo' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});

describe('updateCategory', () => {
  it('returns NotFoundError for an unknown id', async () => {
    mockFirst.mockResolvedValueOnce(null);

    const result = await updateCategory('missing', { isActive: false });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(NotFoundError);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('updates a category name and invalidates the catalog cache', async () => {
    mockFirst.mockResolvedValueOnce(OLEO); // existing
    mockFirst.mockResolvedValueOnce(null); // name not taken
    mockUpdate.mockResolvedValueOnce({ ...OLEO, name: 'Óleo Essencial' });

    const result = await updateCategory(OLEO.id, { name: 'Óleo Essencial' });

    expect(result).toEqual({ ok: true, value: { ...OLEO, name: 'Óleo Essencial' } });
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Óleo Essencial' }));
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith();
  });

  it('deactivates a category, inside a transaction, while another category is still active', async () => {
    mockFirst.mockResolvedValueOnce(OLEO); // existing
    lockedActiveIds = [OLEO.id, BLEND.id]; // locked active rows
    mockTxUpdate.mockResolvedValueOnce({ ...OLEO, isActive: false });

    const result = await updateCategory(OLEO.id, { isActive: false });

    expect(result).toEqual({ ok: true, value: { ...OLEO, isActive: false } });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxUpdate.mock.calls[0][0]).toEqual(expect.objectContaining({ isActive: false }));
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith();
  });

  it('rejects deactivating the only active category with ConflictError, leaving it unchanged', async () => {
    mockFirst.mockResolvedValueOnce(OLEO); // existing
    lockedActiveIds = [OLEO.id]; // it is the only active one

    const result = await updateCategory(OLEO.id, { isActive: false });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
    expect(mockTxUpdate).not.toHaveBeenCalled();
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('allows re-saving an already-inactive category as inactive without the last-active check', async () => {
    mockFirst.mockResolvedValueOnce(KIT_INACTIVE);
    mockUpdate.mockResolvedValueOnce(KIT_INACTIVE);

    const result = await updateCategory(KIT_INACTIVE.id, { isActive: false });

    expect(result.ok).toBe(true);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('maps a unique-constraint loss on create (concurrent same name) to ConflictError', async () => {
    mockFirst
      .mockResolvedValueOnce(null) // pre-check: name free
      .mockResolvedValueOnce(OLEO); // re-read after the insert failed: a racer took it
    mockCreate.mockRejectedValueOnce(new Error('duplicate key value violates unique constraint "Category_name_key"'));

    const result = await createCategory({ name: 'Óleo' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
  });

  it('rethrows an insert failure that is not a name collision', async () => {
    mockFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mockCreate.mockRejectedValueOnce(new Error('connection lost'));

    await expect(createCategory({ name: 'Óleo' })).rejects.toThrow('connection lost');
  });

  it('rejects renaming onto another category name with ConflictError', async () => {
    mockFirst
      .mockResolvedValueOnce(OLEO) // existing
      .mockResolvedValueOnce(BLEND); // name taken by a different row

    const result = await updateCategory(OLEO.id, { name: 'Blend' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('assertActiveCategory', () => {
  it('accepts an existing active category', async () => {
    mockFirst.mockResolvedValueOnce(OLEO);

    const result = await assertActiveCategory(OLEO.id);

    expect(result).toEqual({ ok: true, value: OLEO });
  });

  it('rejects an unknown id with ValidationError', async () => {
    mockFirst.mockResolvedValueOnce(null);

    const result = await assertActiveCategory('missing');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ValidationError);
  });

  it('rejects an inactive category with ValidationError', async () => {
    mockFirst.mockResolvedValueOnce(KIT_INACTIVE);

    const result = await assertActiveCategory(KIT_INACTIVE.id);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ValidationError);
  });
});
