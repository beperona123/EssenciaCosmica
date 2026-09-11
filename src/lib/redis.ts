import Redis from 'ioredis';

const globalForRedis = global as unknown as { redis: Redis };

// `lazyConnect: true` — the socket opens on first command, not at import
// time. Every call site (`redis.get`/`set`/...) auto-connects transparently
// on that first use; this only changes when the connection opens, not any
// call site's behavior. Shrinks the blast radius of a spec that imports this
// module transitively but never actually calls it — see
// openspec/specs/test-suite-integrity/spec.md.
export const redis =
  globalForRedis.redis ||
  new Redis(process.env.REDIS_URL || 'redis://localhost:6379', { lazyConnect: true });

if (process.env.NODE_ENV !== 'production') globalForRedis.redis = redis;
