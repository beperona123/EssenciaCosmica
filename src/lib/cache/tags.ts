import { revalidateTag } from 'next/cache';
import { CACHE_TAGS, type CacheTag, invalidateTagsServerFree } from './serverFreeInvalidate';
import { logError } from '@/lib/log';

export { CACHE_TAGS, invalidateTagsServerFree };
export type { CacheTag };

// Revalida localmente com { expire: 0 } para expiração imediata e registra timestamp no Redis para multi-instância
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

export function invalidateCacheTag(tag: CacheTag): void {
  revalidateTag(tag, { expire: 0 });
  invalidateTagsServerFree([tag]).catch((err) => {
    logError('cache/tags', 'Failed to coordinate cache tag invalidation via Redis', err);
  });
}
