import { createRedisTagCacheHandler } from './cacheHandler';
import { redis } from '@/lib/redis';
import type { CacheEntry } from 'next/dist/server/lib/cache-handlers/types';

jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn(),
    set: jest.fn(),
    mget: jest.fn(),
    pipeline: jest.fn(),
  },
}));

function createEntry(options: {
  value?: string;
  tags?: string[];
  timestamp?: number;
  revalidate?: number;
  expire?: number;
  stale?: number;
}): CacheEntry {
  const content = options.value ?? 'test-payload';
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
    revalidate: options.revalidate ?? 900,
    expire: options.expire ?? 3600,
    stale: options.stale ?? 300,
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

describe('RedisTagCacheHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis as unknown as { redis: typeof redis }).redis = redis;
    (redis.mget as jest.Mock).mockResolvedValue([]);
    (redis.set as jest.Mock).mockResolvedValue('OK');
  });

  it('sets and gets entries within one instance, preserving readable stream', async () => {
    const handler = createRedisTagCacheHandler();
    const entry = createEntry({ value: 'hello-world', tags: ['product:1'] });

    await handler.set('product-1', Promise.resolve(entry));

    const retrieved1 = await handler.get('product-1', []);
    expect(retrieved1).toBeDefined();
    expect(retrieved1?.tags).toEqual(['product:1']);
    expect(await streamToString(retrieved1!.value)).toBe('hello-world');

    // Second read from memory still works via stream tee
    const retrieved2 = await handler.get('product-1', []);
    expect(retrieved2).toBeDefined();
    expect(await streamToString(retrieved2!.value)).toBe('hello-world');
  });

  it('marks an entry stale after a newer tag timestamp in Redis', async () => {
    const handler = createRedisTagCacheHandler();
    const now = Date.now();
    const entry = createEntry({ value: 'product-data', tags: ['product:2'], timestamp: now - 5000 });

    await handler.set('product-2', Promise.resolve(entry));

    // Newer invalidation timestamp for product:2
    (redis.mget as jest.Mock).mockResolvedValue([String(now - 1000)]);

    const staleEntry = await handler.get('product-2', []);
    expect(staleEntry).toBeUndefined();
  });

  it('issues no Redis commands while idle (scenario: The store is idle)', async () => {
    createRedisTagCacheHandler();

    // Idle for simulated time with no requests
    expect(redis.mget).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.get).not.toHaveBeenCalled();
  });

  it('throttles MGET to at most one per 3 seconds under concurrent reads', async () => {
    const handler = createRedisTagCacheHandler();
    const now = Date.now();
    const entry1 = createEntry({ value: 'item-1', tags: ['tag:a'], timestamp: now });
    const entry2 = createEntry({ value: 'item-2', tags: ['tag:b'], timestamp: now });

    await handler.set('item-1', Promise.resolve(entry1));
    await handler.set('item-2', Promise.resolve(entry2));

    (redis.mget as jest.Mock).mockResolvedValue([String(now - 1000), String(now - 1000)]);

    // 5 concurrent reads
    const results = await Promise.all([
      handler.get('item-1', []),
      handler.get('item-2', []),
      handler.get('item-1', []),
      handler.get('item-2', []),
      handler.get('item-1', []),
    ]);

    expect(results.every((r) => r !== undefined)).toBe(true);
    // Only one MGET call was executed across all concurrent reads
    expect(redis.mget).toHaveBeenCalledTimes(1);

    // Immediate subsequent read within 3 seconds should not trigger another MGET
    await handler.get('item-1', []);
    expect(redis.mget).toHaveBeenCalledTimes(1);
  });

  it('fails open on Redis error and returns cached value without throwing (scenario: Redis is down)', async () => {
    const handler = createRedisTagCacheHandler();
    const entry = createEntry({ value: 'resilient-content', tags: ['store-config'] });

    await handler.set('config-key', Promise.resolve(entry));

    (redis.mget as jest.Mock).mockRejectedValue(new Error('Redis connection timeout'));

    let result: CacheEntry | undefined;
    await expect((async () => {
      result = await handler.get('config-key', []);
    })()).resolves.not.toThrow();

    expect(result).toBeDefined();
    expect(await streamToString(result!.value)).toBe('resilient-content');
  });

  it('marks an entry stale when performance-clock entry.timestamp is slightly ahead of Date.now() invalidation', async () => {
    const handler = createRedisTagCacheHandler();
    const now = Date.now();
    // Freeze the wall clock: `set()` clamps entry.timestamp to its own `Date.now()` read, so a real
    // 1 ms tick between this read and that one made the clamp land on now+1 and the entry look fresh.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      // Next.js sets entry.timestamp via `performance.timeOrigin + performance.now()`, which can
      // sit ~1ms ahead of `Date.now()` in the same wall-clock window.
      const entry = createEntry({ value: 'stale-catalog', tags: ['catalog'], timestamp: now + 2 });
      await handler.set('catalog-list', Promise.resolve(entry));
      (redis.mget as jest.Mock).mockResolvedValue([String(now + 1)]);
      const refreshed = await handler.get('catalog-list', []);
      expect(refreshed).toBeUndefined();
    } finally {
      clock.mockRestore();
    }
  });

  it('never writes cache entries or payload to Redis (scenario: Redis keys are inspected)', async () => {
    const handler = createRedisTagCacheHandler();
    const payload = 'secret-rendered-html-do-not-store-in-redis';
    const entry = createEntry({ value: payload, tags: ['catalog'] });

    await handler.set('page-catalog', Promise.resolve(entry));
    await handler.get('page-catalog', []);

    // Inspect all Redis calls: payload or entry key must never appear
    const setCalls = (redis.set as jest.Mock).mock.calls;
    for (const call of setCalls) {
      expect(call[0]).not.toBe('page-catalog');
      expect(call[1]).not.toContain(payload);
    }
  });
});
