import { CACHE_TAGS, type CacheTag } from './tags';

export { CACHE_TAGS };
export type { CacheTag };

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
    console.warn('Failed to record tag invalidation timestamps in Redis:', error);
  }
}
