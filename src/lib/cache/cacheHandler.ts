import Redis from 'ioredis';
import type { CacheEntry, CacheHandler } from 'next/dist/server/lib/cache-handlers/types';

export interface RedisTagCacheHandlerOptions {
  redis?: Redis;
  throttleMs?: number;
  maxEntries?: number;
}

const DEFAULT_THROTTLE_MS = 3000;
const DEFAULT_MAX_ENTRIES = 1000;

function getRedisClient(injected?: Redis): Redis {
  if (injected) return injected;
  const globalObj = globalThis as unknown as { redis?: Redis };
  if (globalObj.redis) {
    return globalObj.redis;
  }
  const client = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', { lazyConnect: true });
  if (process.env.NODE_ENV !== 'production') {
    globalObj.redis = client;
  }
  return client;
}

export function createRedisTagCacheHandler(options: RedisTagCacheHandlerOptions = {}): CacheHandler {
  const client = getRedisClient(options.redis);
  const throttleMs = options.throttleMs ?? DEFAULT_THROTTLE_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;

  const memoryCache = new Map<string, CacheEntry>();
  const pendingSets = new Map<string, Promise<void>>();
  const knownTags = new Set<string>();
  const localTagTimestamps = new Map<string, number>();

  let lastRefresh = 0;
  let refreshPromise: Promise<void> | null = null;

  async function refreshTagsIfNeeded(): Promise<void> {
    if (knownTags.size === 0) return;
    const now = Date.now();
    if (now - lastRefresh < throttleMs) return;

    if (refreshPromise) {
      return refreshPromise;
    }

    refreshPromise = (async () => {
      try {
        const tags = Array.from(knownTags);
        if (tags.length === 0) return;

        const keys = tags.map((t) => `cache:tag:${t}`);
        const values = await client.mget(keys);

        for (let i = 0; i < tags.length; i++) {
          const tag = tags[i];
          const val = values[i];
          if (val !== null && val !== undefined) {
            const parsed = Number(val);
            if (!Number.isNaN(parsed)) {
              localTagTimestamps.set(tag, Math.max(localTagTimestamps.get(tag) || 0, parsed));
            }
          }
        }
        lastRefresh = Date.now();
      } catch (error) {
        // Fail open per D3: keep previous tag view, don't throw to visitor
        // eslint-disable-next-line no-console
        console.warn('RedisTagCacheHandler: failed to refresh tags from Redis', error);
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  }

  return {
    async get(cacheKey: string, softTags: string[] = []): Promise<CacheEntry | undefined> {
      const pending = pendingSets.get(cacheKey);
      if (pending) {
        await pending;
      }

      const entry = memoryCache.get(cacheKey);
      if (!entry) {
        return undefined;
      }

      const now = Date.now();
      if (now > entry.timestamp + entry.revalidate * 1000) {
        memoryCache.delete(cacheKey);
        return undefined;
      }

      await refreshTagsIfNeeded();

      // Check if any tag of the entry has been invalidated
      for (const tag of entry.tags) {
        const tagTime = localTagTimestamps.get(tag) || 0;
        if (tagTime > entry.timestamp) {
          memoryCache.delete(cacheKey);
          return undefined;
        }
      }

      // Check soft tags as well
      for (const tag of softTags) {
        const tagTime = localTagTimestamps.get(tag) || 0;
        if (tagTime > entry.timestamp) {
          memoryCache.delete(cacheKey);
          return undefined;
        }
      }

      // ReadableStream can only be consumed once, tee it for the caller and internal storage
      const [returnStream, savedStream] = entry.value.tee();
      entry.value = savedStream;

      return {
        ...entry,
        value: returnStream,
      };
    },

    async set(cacheKey: string, pendingEntry: Promise<CacheEntry>): Promise<void> {
      const setStartedAt = Date.now();
      let resolvePending: () => void = () => {};
      const pendingPromise = new Promise<void>((resolve) => {
        resolvePending = resolve;
      });
      pendingSets.set(cacheKey, pendingPromise);

      try {
        const entry = await pendingEntry;
        for (const tag of entry.tags) {
          knownTags.add(tag);
        }

        if (memoryCache.size >= maxEntries) {
          const oldestKey = memoryCache.keys().next().value;
          if (oldestKey !== undefined) {
            memoryCache.delete(oldestKey);
          }
        }

        // Next.js records `entry.timestamp` with `performance.timeOrigin + performance.now()`,
        // which can sit ~1ms ahead of `Date.now()` used by `updateTags` and `invalidateTagsServerFree`.
        // Clamping to `setStartedAt` keeps entries in the same `Date.now()` domain so same-window
        // invalidations are never skipped.
        memoryCache.set(cacheKey, {
          ...entry,
          timestamp: Math.min(entry.timestamp, setStartedAt),
        });
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn('RedisTagCacheHandler: failed to store cache entry', error);
      } finally {
        resolvePending();
        pendingSets.delete(cacheKey);
      }
    },

    async refreshTags(): Promise<void> {
      await refreshTagsIfNeeded();
    },

    async getExpiration(tags: string[]): Promise<number> {
      for (const tag of tags) {
        knownTags.add(tag);
      }
      await refreshTagsIfNeeded();
      const expirations = tags.map((t) => localTagTimestamps.get(t) || 0);
      return Math.max(...expirations, 0);
    },

    async updateTags(tags: string[], _durations?: { expire?: number }): Promise<void> {
      const now = Date.now();
      for (const tag of tags) {
        knownTags.add(tag);
        localTagTimestamps.set(tag, now);
      }

      // Invalidate matching entries in memory
      for (const [key, entry] of memoryCache.entries()) {
        if (entry.tags.some((t) => tags.includes(t))) {
          memoryCache.delete(key);
        }
      }

      // Write tag timestamps to Redis per D1/D4
      try {
        const pipeline = client.pipeline();
        for (const tag of tags) {
          pipeline.set(`cache:tag:${tag}`, String(now));
        }
        await pipeline.exec();
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn('RedisTagCacheHandler: failed to write tag invalidation to Redis', error);
      }
    },
  };
}

const defaultHandler: CacheHandler = createRedisTagCacheHandler();
export default defaultHandler;
