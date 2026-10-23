import { revalidateTag } from 'next/cache';
import { CACHE_TAGS, type CacheTag, invalidateTagsServerFree } from './serverFreeInvalidate';
import { logError } from '@/lib/log';

export { CACHE_TAGS, invalidateTagsServerFree };
export type { CacheTag };

/**
 * Server-side invalidation helper: calls Next.js revalidateTag inside the server process
 * and writes invalidation timestamps to Redis for multi-instance coordination.
 */
export async function invalidateTags(tags: string | readonly string[]): Promise<void> {
  const tagList = Array.isArray(tags) ? tags : [tags];
  for (const tag of tagList) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (err) {
      logError('cache/tags', `revalidateTag failed for tag "${tag}"`, err);
    }
  }
  await invalidateTagsServerFree(tagList);
}

/**
 * Invalidates a cache tag across all pages that use it.
 * Uses `{ expire: 0 }` to ensure immediate expiration for Route Handlers and external mutations,
 * and asynchronously records the invalidation timestamp in Redis.
 */
export function invalidateCacheTag(tag: CacheTag): void {
  revalidateTag(tag, { expire: 0 });
  invalidateTagsServerFree([tag]).catch((err) => {
    logError('cache/tags', 'Failed to coordinate cache tag invalidation via Redis', err);
  });
}
