import type { PoolConfig } from 'pg';

/**
 * Maximum PostgreSQL pool connections per app replica.
 * Sized for two Railway replicas against Managed Postgres connection limits.
 */
export const DB_POOL_MAX = 8;
export const DB_CONNECTION_TIMEOUT_MS = 20_000;
export const DB_IDLE_TIMEOUT_MS = 30_000;

/**
 * Builds the `pg.Pool` configuration shared by the Prisma Next runtime.
 */
export function createDbPoolConfig(connectionString: string): PoolConfig {
  return {
    connectionString,
    max: DB_POOL_MAX,
    connectionTimeoutMillis: DB_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
  };
}
