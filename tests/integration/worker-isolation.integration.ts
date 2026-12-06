import crypto from 'crypto';
import pg from 'pg';
import { redis } from '@/lib/redis';
import { db } from '@/prisma/db';
import {
  integrationWorkerId,
  redisKeyPrefix,
  workerDatabaseName,
  workerDatabaseUrl,
} from '../../scripts/lib/integrationWorkers';
import { testCategoryId } from './fixtures/category';
import { clearWorkerRedis, workerRedisKeys } from './workerRedis';

/**
 * test-integration-parallel-isolation: two Jest workers run at once, each on its own database clone
 * and Redis key prefix, so one worker's writes and per-test cleanup never reach the other's.
 */

const workerId = integrationWorkerId(process.env);
const otherWorkerId = workerId === 1 ? 2 : 1;
const baseUrl = process.env.INTEGRATION_BASE_DATABASE_URL!;

async function countCategories(databaseUrl: string, name: string): Promise<number> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ n: string }>('SELECT count(*)::text AS n FROM "Category" WHERE name = $1', [name]);
    return Number(rows[0].n);
  } finally {
    await client.end();
  }
}

describe('integration worker isolation', () => {
  it("runs on this worker's own database clone", () => {
    const base = new URL(baseUrl).pathname.slice(1);
    expect(new URL(process.env.DATABASE_URL!).pathname.slice(1)).toBe(workerDatabaseName(base, workerId));
  });

  it("writes rows only into this worker's database, never the other worker's or the template", async () => {
    const name = `isolation-probe-${crypto.randomUUID()}`;
    const id = await testCategoryId(name);
    try {
      expect(await countCategories(workerDatabaseUrl(baseUrl, workerId), name)).toBe(1);
      expect(await countCategories(workerDatabaseUrl(baseUrl, otherWorkerId), name)).toBe(0);
      expect(await countCategories(baseUrl, name)).toBe(0);
    } finally {
      await db.orm.public.Category.where({ id }).delete();
    }
  });

  it("per-test Redis cleanup removes this worker's keys and leaves the other worker's", async () => {
    const otherKey = `${redisKeyPrefix(otherWorkerId)}isolation-probe:${crypto.randomUUID()}`;
    const raw = redis.duplicate({ keyPrefix: '' });
    try {
      await raw.set(otherKey, '1', 'EX', 60);
      await redis.set('isolation-probe:mine', '1', 'EX', 60);
      expect(await workerRedisKeys('isolation-probe:*')).toEqual(['isolation-probe:mine']);
      expect(await raw.exists(`${redisKeyPrefix(workerId)}isolation-probe:mine`)).toBe(1);

      await clearWorkerRedis();

      expect(await redis.exists('isolation-probe:mine')).toBe(0);
      expect(await raw.exists(otherKey)).toBe(1);
    } finally {
      await raw.del(otherKey);
      raw.disconnect();
    }
  });
});
