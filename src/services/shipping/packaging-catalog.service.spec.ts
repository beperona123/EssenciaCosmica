import { ConflictError, NotFoundError } from '@/lib/errors';

const mockWhere = jest.fn();
const mockAll = jest.fn();
const mockCreate = jest.fn();
const mockFirst = jest.fn();
const mockUpdate = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        PackagingOption: {
          where: mockWhere,
          all: mockAll,
          create: mockCreate,
        },
      },
    },
  },
}));

import { getActivePackagingOptions, updatePackagingOption } from './packaging-catalog.service';

const ACTIVE_BOX = { id: 'box-1', isActive: true, isPlaceholder: false };
const INACTIVE_BOX = { id: 'box-2', isActive: false, isPlaceholder: false };

beforeEach(() => {
  jest.clearAllMocks();
  mockWhere.mockReturnValue({ all: mockAll, first: mockFirst, update: mockUpdate });
});

describe('getActivePackagingOptions', () => {
  it('seeds one active placeholder box when the entire table is empty', async () => {
    mockAll
      .mockResolvedValueOnce([]) // where({isActive:true}).all()
      .mockResolvedValueOnce([]); // unfiltered .all() — whole-table check
    const seeded = { id: 'seeded-1', isActive: true, isPlaceholder: true };
    mockCreate.mockResolvedValueOnce(seeded);

    const result = await getActivePackagingOptions();

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        isActive: true,
        isPlaceholder: true,
        name: expect.stringContaining('PLACEHOLDER'),
      }),
    );
    expect(result).toEqual([seeded]);
  });

  it('returns an empty list without reseeding when every row has been deactivated', async () => {
    mockAll
      .mockResolvedValueOnce([]) // where({isActive:true}).all() — none active
      .mockResolvedValueOnce([INACTIVE_BOX]); // unfiltered .all() — table not empty

    const result = await getActivePackagingOptions();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it('returns the existing active rows unchanged when the catalog already has one', async () => {
    mockAll.mockResolvedValueOnce([ACTIVE_BOX]); // where({isActive:true}).all()

    const result = await getActivePackagingOptions();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockWhere).toHaveBeenCalledWith({ isActive: true });
    expect(result).toEqual([ACTIVE_BOX]);
  });
});

describe('updatePackagingOption — destructive-action guard', () => {
  it('throws NotFoundError when the packaging option does not exist', async () => {
    mockFirst.mockResolvedValueOnce(null);

    await expect(updatePackagingOption('nonexistent', { name: 'Box' })).rejects.toThrow(NotFoundError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('rejects deactivation with ConflictError when it is the last active packaging option', async () => {
    mockFirst.mockResolvedValueOnce(ACTIVE_BOX);
    mockAll.mockResolvedValueOnce([ACTIVE_BOX]);

    await expect(updatePackagingOption('box-1', { isActive: false })).rejects.toThrow(ConflictError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('allows deactivation when other active packaging options exist', async () => {
    const box2 = { id: 'box-2', isActive: true, isPlaceholder: false };
    mockFirst.mockResolvedValueOnce(ACTIVE_BOX);
    mockAll.mockResolvedValueOnce([ACTIVE_BOX, box2]);
    const updated = { ...ACTIVE_BOX, isActive: false, isPlaceholder: false };
    mockUpdate.mockResolvedValueOnce(updated);

    const result = await updatePackagingOption('box-1', { isActive: false });

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        isActive: false,
        isPlaceholder: false,
      }),
    );
    expect(result).toEqual(updated);
  });

  it('allows updates to fields other than isActive even on the last active packaging option', async () => {
    mockFirst.mockResolvedValueOnce(ACTIVE_BOX);
    const updated = { ...ACTIVE_BOX, name: 'Nova Caixa', isPlaceholder: false };
    mockUpdate.mockResolvedValueOnce(updated);

    const result = await updatePackagingOption('box-1', { name: 'Nova Caixa' });

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Nova Caixa',
        isPlaceholder: false,
      }),
    );
    expect(result).toEqual(updated);
  });
});
