import { invalidateCatalog } from './catalogCache';
import { invalidateTags } from '@/lib/cache/tags';

jest.mock('@/lib/cache/tags', () => ({
  invalidateTags: jest.fn().mockResolvedValue(undefined),
}));

describe('invalidateCatalog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('invalidates "catalog" tag when called without arguments', async () => {
    await invalidateCatalog();
    expect(invalidateTags).toHaveBeenCalledTimes(1);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog']);
  });

  it('invalidates "catalog" tag when called with undefined or empty array', async () => {
    await invalidateCatalog(undefined);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog']);

    jest.clearAllMocks();
    await invalidateCatalog([]);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog']);
  });

  it('invalidates "catalog" and "product:<id>" when called with a single product ID string', async () => {
    await invalidateCatalog('prod-123');
    expect(invalidateTags).toHaveBeenCalledTimes(1);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog', 'product:prod-123']);
  });

  it('invalidates "catalog" and all "product:<id>" when called with an array of product IDs', async () => {
    await invalidateCatalog(['prod-1', 'prod-2']);
    expect(invalidateTags).toHaveBeenCalledTimes(1);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog', 'product:prod-1', 'product:prod-2']);
  });

  it('deduplicates tags and ignores empty or null values', async () => {
    await invalidateCatalog(['prod-1', 'prod-1', '', null as unknown as string, undefined as unknown as string, 'prod-2']);
    expect(invalidateTags).toHaveBeenCalledTimes(1);
    expect(invalidateTags).toHaveBeenCalledWith(['catalog', 'product:prod-1', 'product:prod-2']);
  });
});
