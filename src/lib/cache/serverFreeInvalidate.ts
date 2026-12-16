import { logError } from '@/lib/log';

export const CACHE_TAGS = {
  STORE_CONFIG: 'store-config',
  CATALOG: 'catalog',
} as const;

export type CacheTag = typeof CACHE_TAGS[keyof typeof CACHE_TAGS];

// Grava apenas timestamps no Redis sem importar next/cache para uso em scripts de seed e fixtures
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
