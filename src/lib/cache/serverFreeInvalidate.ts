import { logError } from '@/lib/log';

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
 * Only writes tag timestamps to Redis under `cache:tag:<tag>`, completely free of next/cache dependencies.
 */
export async function invalidateTagsServerFree(tags: string | readonly string[]): Promise<void> {
  const tagList = Array.isArray(tags) ? tags : [tags];
  if (tagList.length === 0) return;

  const { redis } = await import('@/lib/redis');
  const now = Date.now();
  try {
    const pipeline = redis.pipeline();
    for (const tag of tagList) {
      pipeline.set(`cache:tag:${tag}`, String(now));
    }
    await pipeline.exec();
  } catch (error) {
    logError('serverFreeInvalidate', 'Failed to record tag invalidation timestamps in Redis', error);
  }
}
