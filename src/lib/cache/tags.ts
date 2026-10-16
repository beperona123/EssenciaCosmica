import { revalidateTag } from 'next/cache';

/**
 * Cache tags used across the application for tag-based server cache invalidation.
 */
export const CACHE_TAGS = {
  STORE_CONFIG: 'store-config',
} as const;

export type CacheTag = typeof CACHE_TAGS[keyof typeof CACHE_TAGS];

/**
 * Invalidates a cache tag across all pages that use it.
 * Uses `{ expire: 0 }` to ensure immediate expiration for Route Handlers and external mutations.
 */
export function invalidateCacheTag(tag: CacheTag): void {
  revalidateTag(tag, { expire: 0 });
}
