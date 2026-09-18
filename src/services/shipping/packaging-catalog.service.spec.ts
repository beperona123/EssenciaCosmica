const mockWhere = jest.fn();
const mockAll = jest.fn();
const mockCreate = jest.fn();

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

import { getActivePackagingOptions } from './packaging-catalog.service';

const ACTIVE_BOX = { id: 'box-1', isActive: true, isPlaceholder: false };
const INACTIVE_BOX = { id: 'box-2', isActive: false, isPlaceholder: false };

beforeEach(() => {
  jest.clearAllMocks();
  mockWhere.mockReturnValue({ all: mockAll });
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
