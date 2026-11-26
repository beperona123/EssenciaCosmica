import { ServiceUnavailableError } from '@/lib/errors';

const SERIALIZATION_FAILURE_SQLSTATE = '40001';
const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 25;
const JITTER_MS = 50;

/**
 * Detects a Postgres serialization-failure error (`40001`) surfaced directly
 * or wrapped in a `cause` chain by the SQL driver.
 */
export function isSerializationFailure(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current != null; depth++) {
    const rec = current as { sqlState?: unknown; code?: unknown; cause?: unknown };
    if (rec.sqlState === SERIALIZATION_FAILURE_SQLSTATE || rec.code === SERIALIZATION_FAILURE_SQLSTATE) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

/**
 * Retries a `SERIALIZABLE` transaction a small bounded number of times on
 * Postgres SQLSTATE `40001` with jittered backoff. Surfaces a retryable 503
 * `ServiceUnavailableError` once attempts are exhausted instead of a raw 500.
 */
export async function withSerializationRetry<T>(
  run: () => Promise<T>,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (!isSerializationFailure(err)) {
        throw err;
      }
      if (attempt >= maxAttempts) {
        throw new ServiceUnavailableError(
          'Serialization failure retries exhausted; caller should retry.',
          { cause: err },
        );
      }
      const delayMs = BASE_BACKOFF_MS * attempt + Math.random() * JITTER_MS;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
