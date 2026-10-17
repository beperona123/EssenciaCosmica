import { revalidateTag } from 'next/cache';

/**
 * Cache tags used across the application for tag-based server cache invalidation.
 */
export const CACHE_TAGS = {
  STORE_CONFIG: 'store-config',
  CATALOG: 'catalog',
} as const;

export type CacheTag = typeof CACHE_TAGS[keyof typeof CACHE_TAGS];

/**
 * Server-free invalidation helper for scripts (seed, seed:reset) and test fixtures.
 * Only writes tag timestamps to Redis under `cache:tag:<tag>`, avoiding next/cache dependencies.
 */
export async function invalidateTagsServerFree(tags: string | readonly string[]): Promise<void> {
  const { invalidateTagsServerFree: doInvalidate } = await import('./serverFreeInvalidate');
  return doInvalidate(tags);
}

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
      console.warn(`revalidateTag failed for tag "${tag}":`, err);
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
    console.warn('Failed to coordinate cache tag invalidation via Redis:', err);
  });
}
