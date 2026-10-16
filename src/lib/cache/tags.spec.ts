import { CACHE_TAGS, invalidateCacheTag } from './tags';
import { revalidateTag } from 'next/cache';

jest.mock('next/cache', () => ({
  revalidateTag: jest.fn(),
}));

describe('cache tags helper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('defines CACHE_TAGS.STORE_CONFIG as store-config', () => {
    expect(CACHE_TAGS.STORE_CONFIG).toBe('store-config');
  });

  it('invalidates a cache tag with immediate expiry ({ expire: 0 })', () => {
    invalidateCacheTag(CACHE_TAGS.STORE_CONFIG);
    expect(revalidateTag).toHaveBeenCalledWith('store-config', { expire: 0 });
  });
});
