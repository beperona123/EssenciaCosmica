import { ServiceUnavailableError } from '@/lib/errors';

const SERIALIZATION_FAILURE_SQLSTATE = '40001';
const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 25;
const JITTER_MS = 50;

// Detecta SQLSTATE 40001 direto ou aninhado na cadeia cause do driver SQL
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

// Retenta transação SERIALIZABLE com backoff e jitter em SQLSTATE 40001; converte exaustão em 503 ServiceUnavailableError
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
