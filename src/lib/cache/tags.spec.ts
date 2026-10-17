import { CACHE_TAGS, invalidateCacheTag, invalidateTags, invalidateTagsServerFree } from './tags';
import { revalidateTag } from 'next/cache';

jest.mock('next/cache', () => ({
  revalidateTag: jest.fn(),
}));

const mockSet = jest.fn().mockReturnThis();
const mockExec = jest.fn().mockResolvedValue([]);
const mockPipeline = jest.fn(() => ({
  set: mockSet,
  exec: mockExec,
}));

jest.mock('@/lib/redis', () => ({
  redis: {
    pipeline: () => mockPipeline(),
  },
}));

describe('cache tags helper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('defines CACHE_TAGS.STORE_CONFIG as store-config and CATALOG as catalog', () => {
    expect(CACHE_TAGS.STORE_CONFIG).toBe('store-config');
    expect(CACHE_TAGS.CATALOG).toBe('catalog');
  });

  it('invalidates a cache tag with immediate expiry ({ expire: 0 }) and triggers Redis write', async () => {
    invalidateCacheTag(CACHE_TAGS.STORE_CONFIG);
    expect(revalidateTag).toHaveBeenCalledWith('store-config', { expire: 0 });
    // Let async promise queue drain
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockPipeline).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith('cache:tag:store-config', expect.any(String));
    expect(mockExec).toHaveBeenCalled();
  });

  it('invalidateTags calls revalidateTag for all tags and writes timestamps to Redis', async () => {
    await invalidateTags(['catalog', 'product:1']);
    expect(revalidateTag).toHaveBeenCalledWith('catalog', { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith('product:1', { expire: 0 });
    expect(mockSet).toHaveBeenCalledWith('cache:tag:catalog', expect.any(String));
    expect(mockSet).toHaveBeenCalledWith('cache:tag:product:1', expect.any(String));
    expect(mockExec).toHaveBeenCalled();
  });

  it('invalidateTagsServerFree writes to Redis without calling revalidateTag', async () => {
    await invalidateTagsServerFree(['catalog']);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith('cache:tag:catalog', expect.any(String));
    expect(mockExec).toHaveBeenCalled();
  });
});
