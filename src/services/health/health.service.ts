import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { logError } from '@/lib/log';

export type CheckStatus = 'ok' | 'error';
export type HealthComponent = 'database' | 'migrations' | 'redis';

export interface ReadinessChecks {
  database: CheckStatus;
  migrations: CheckStatus;
  redis: CheckStatus;
}

export interface ReadinessResult {
  ready: boolean;
  checks: ReadinessChecks;
  failing: HealthComponent[];
}

const HEALTH_CHECK_TIMEOUT_MS = 3000;
const MISSING_MARKER_SQLSTATES = new Set(['42P01', '3F000']);

function extractPgErrorCode(error: unknown, depth = 0): string | undefined {
  if (!error || typeof error !== 'object' || depth > 2) return undefined;
  const record = error as { code?: unknown; cause?: unknown };
  if (typeof record.code === 'string') return record.code;
  return extractPgErrorCode(record.cause, depth + 1);
}

async function withTimeout<T>(promise: PromiseLike<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} health check timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function checkDatabaseAndMigrations(): Promise<{ database: CheckStatus; migrations: CheckStatus }> {
  try {
    const plan = db.raw
      .sql`SELECT core_hash FROM prisma_contract.marker WHERE space = 'app'`
      .returnsRow({ core_hash: 'pg/text@1' })
      .build();

    const rows = await withTimeout(db.runtime().query(plan), HEALTH_CHECK_TIMEOUT_MS, 'database');
    const actualHash = rows[0]?.core_hash;
    const expectedHash = db.contract.storage.storageHash;

    if (actualHash !== expectedHash) {
      logError('health', 'Prisma contract marker mismatch or missing', {
        hasMarker: Boolean(actualHash),
      });
      return { database: 'ok', migrations: 'error' };
    }

    return { database: 'ok', migrations: 'ok' };
  } catch (error) {
    const pgCode = extractPgErrorCode(error);
    if (pgCode && MISSING_MARKER_SQLSTATES.has(pgCode)) {
      logError('health', 'Prisma contract marker table or schema missing', { pgCode });
      return { database: 'ok', migrations: 'error' };
    }

    logError('health', 'Database readiness check failed', { pgCode: pgCode ?? 'unknown' });
    return { database: 'error', migrations: 'error' };
  }
}

async function checkRedis(): Promise<CheckStatus> {
  try {
    const pong = await withTimeout(redis.ping(), HEALTH_CHECK_TIMEOUT_MS, 'redis');
    if (pong !== 'PONG') {
      logError('health', 'Unexpected Redis PING response');
      return 'error';
    }
    return 'ok';
  } catch {
    logError('health', 'Redis readiness check failed');
    return 'error';
  }
}

/**
 * Verifies database reachability, Prisma contract marker consistency, and Redis responsiveness.
 */
export async function checkReadiness(): Promise<ReadinessResult> {
  const [dbResult, redisStatus] = await Promise.all([
    checkDatabaseAndMigrations(),
    checkRedis(),
  ]);

  const checks: ReadinessChecks = {
    database: dbResult.database,
    migrations: dbResult.migrations,
    redis: redisStatus,
  };

  const failing: HealthComponent[] = [];
  if (checks.database === 'error') {
    failing.push('database');
  } else if (checks.migrations === 'error') {
    failing.push('migrations');
  }
  if (checks.redis === 'error') {
    failing.push('redis');
  }

  return {
    ready: failing.length === 0,
    checks,
    failing,
  };
}
