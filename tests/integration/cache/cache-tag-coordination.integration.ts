import { redis } from '@/lib/redis';
import { createRedisTagCacheHandler } from '@/lib/cache/cacheHandler';
import { invalidateTagsServerFree } from '@/lib/cache/serverFreeInvalidate';
import { workerRedisKeys } from '../workerRedis';
import type { CacheEntry } from 'next/dist/server/lib/cache-handlers/types';

function createEntry(options: {
  value?: string;
  tags?: string[];
  timestamp?: number;
}): CacheEntry {
  const content = options.value ?? 'product-payload';
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(content));
      controller.close();
    },
  });

  return {
    value: stream,
    tags: options.tags ?? ['catalog'],
    timestamp: options.timestamp ?? Date.now(),
    revalidate: 900,
    expire: 3600,
    stale: 300,
  };
}

async function streamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  const concatenated = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    concatenated.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(concatenated);
}

describe('Cache Tag Coordination across Instances (Integration)', () => {
  it('coordinates invalidation across replicas: a sale handled by replica A causes replica B to drop cached data (spec: A sale handled by one replica)', async () => {
    // Two handler instances representing two running app replicas sharing Redis
    const replicaA = createRedisTagCacheHandler({ redis, throttleMs: 50 });
    const replicaB = createRedisTagCacheHandler({ redis, throttleMs: 50 });

    const tag = 'product:perfume-cosmico';
    const entryA = createEntry({ value: 'perfume-v1-replicaA', tags: [tag] });
    const entryB = createEntry({ value: 'perfume-v1-replicaB', tags: [tag] });

    await replicaA.set('perfume-cosmico', Promise.resolve(entryA));
    await replicaB.set('perfume-cosmico', Promise.resolve(entryB));

    // Both replicas serve their cached copy
    const resA1 = await replicaA.get('perfume-cosmico', []);
    const resB1 = await replicaB.get('perfume-cosmico', []);
    expect(resA1).toBeDefined();
    expect(resB1).toBeDefined();
    expect(await streamToString(resA1!.value)).toBe('perfume-v1-replicaA');
    expect(await streamToString(resB1!.value)).toBe('perfume-v1-replicaB');

    // Real sleep (time is the thing under test): the invalidation timestamp (`Date.now()`, ms) must be
    // strictly greater than the entry timestamps, and nothing observable says when the clock ticked.
    await new Promise((resolve) => setTimeout(resolve, 15));

    // Replica A handles a sale and invalidates the tag
    await replicaA.updateTags([tag]);

    // Replica A immediately drops it from its own memory
    const resA2 = await replicaA.get('perfume-cosmico', []);
    expect(resA2).toBeUndefined();

    // Real sleep (time is the thing under test): wait past the 50 ms throttle window of the handler.
    await new Promise((resolve) => setTimeout(resolve, 70));

    // Replica B receives a request for that product and detects the invalidation timestamp in Redis
    const resB2 = await replicaB.get('perfume-cosmico', []);
    expect(resB2).toBeUndefined();
  });

  it('out-of-process writer invalidates replica cache via server-free helper (scenario: A seed runs against a live dev server)', async () => {
    const replica = createRedisTagCacheHandler({ redis, throttleMs: 50 });
    const tag = 'catalog';
    const entry = createEntry({ value: 'catalog-v1', tags: [tag] });

    await replica.set('catalog-page', Promise.resolve(entry));
    const cached = await replica.get('catalog-page', []);
    expect(cached).toBeDefined();

    // Real sleep (time is the thing under test): tag timestamp must be strictly after the entry's.
    await new Promise((resolve) => setTimeout(resolve, 15));

    // Out-of-process script (e.g. seed:reset) invalidates the catalog tag
    await invalidateTagsServerFree([tag]);

    // Real sleep (time is the thing under test): wait past the 50 ms throttle window of the handler.
    await new Promise((resolve) => setTimeout(resolve, 70));

    const refreshed = await replica.get('catalog-page', []);
    expect(refreshed).toBeUndefined();
  });

  it('stores only numeric timestamps in Redis, never cache payloads (scenario: Redis keys are inspected)', async () => {
    const replica = createRedisTagCacheHandler({ redis, throttleMs: 50 });
    const tag = 'product:inspect-keys';
    const payload = 'massive-secret-html-payload';

    await replica.set('inspect-key', Promise.resolve(createEntry({ value: payload, tags: [tag] })));
    await replica.updateTags([tag]);

    const redisKeys = await workerRedisKeys('cache:tag:*');
    expect(redisKeys).toContain(`cache:tag:${tag}`);

    for (const key of redisKeys) {
      const val = await redis.get(key);
      expect(val).toBeDefined();
      // Must be a numeric timestamp string
      const num = Number(val);
      expect(Number.isNaN(num)).toBe(false);
      expect(num).toBeGreaterThan(1700000000000);
      // Payload never stored in Redis
      expect(val).not.toContain(payload);
    }
  });
});
