const mockWhere = jest.fn();
const mockOrderBy = jest.fn();
const mockCreate = jest.fn();

jest.mock('@/prisma/db', () => ({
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
  },
}));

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
  });

  it('rejects a duplicate name with ConflictError and creates nothing', async () => {
    mockFirst.mockResolvedValueOnce(OLEO);

    const result = await createCategory({ name: 'Óleo' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('updateCategory', () => {
  it('returns NotFoundError for an unknown id', async () => {
    mockFirst.mockResolvedValueOnce(null);

    const result = await updateCategory('missing', { isActive: false });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(NotFoundError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('deactivates a category while another category is still active', async () => {
    mockFirst.mockResolvedValueOnce(OLEO); // existing
    mockAll.mockResolvedValueOnce([OLEO, BLEND]); // currently active
    mockUpdate.mockResolvedValueOnce({ ...OLEO, isActive: false });

    const result = await updateCategory(OLEO.id, { isActive: false });

    expect(result).toEqual({ ok: true, value: { ...OLEO, isActive: false } });
    expect(mockUpdate.mock.calls[0][0]).toEqual(expect.objectContaining({ isActive: false }));
  });

  it('rejects deactivating the only active category with ConflictError, leaving it unchanged', async () => {
    mockFirst.mockResolvedValueOnce(OLEO); // existing
    mockAll.mockResolvedValueOnce([OLEO]); // it is the only active one

    const result = await updateCategory(OLEO.id, { isActive: false });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ConflictError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('allows re-saving an already-inactive category as inactive without the last-active check', async () => {
    mockFirst.mockResolvedValueOnce(KIT_INACTIVE);
    mockUpdate.mockResolvedValueOnce(KIT_INACTIVE);

    const result = await updateCategory(KIT_INACTIVE.id, { isActive: false });

    expect(result.ok).toBe(true);
    expect(mockAll).not.toHaveBeenCalled();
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
