import { redis } from '@/lib/redis';
import { ValidationError } from '@/lib/errors';
import { stripKeyPrefix } from '../../scripts/lib/integrationWorkers';

/**
 * Redis helpers for the per-worker key prefix (test-integration-parallel-isolation). ioredis adds
 * `keyPrefix` to command keys but not to KEYS/SCAN patterns, and FLUSHDB would wipe the other
 * worker's keys, so tests clean and list keys through these.
 */

export function workerKeyPrefix(): string {
  const prefix = redis.options.keyPrefix;
  if (!prefix) {
    throw new ValidationError('Redis sem keyPrefix: tests/integration/worker-env.ts não rodou (setupFiles).');
  }
  return prefix;
}

/** Deletes every key of this worker (`SCAN MATCH <prefix>*` + `DEL`), leaving other workers' keys alone. */
export async function clearWorkerRedis(): Promise<void> {
  const prefix = workerKeyPrefix();
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 1000);
    cursor = next;
    if (keys.length > 0) await redis.del(...stripKeyPrefix(keys, prefix));
  } while (cursor !== '0');
}

/** `KEYS <pattern>` inside this worker's prefix, returned without the prefix (ready for the prefixed client). */
export async function workerRedisKeys(pattern: string): Promise<string[]> {
  const prefix = workerKeyPrefix();
  return stripKeyPrefix(await redis.keys(`${prefix}${pattern}`), prefix);
}
