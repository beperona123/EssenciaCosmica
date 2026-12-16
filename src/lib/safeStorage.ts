import { err, ok, type Result } from './result';

function tryAccess<T>(fn: () => T): Result<T, unknown> {
  try {
    return ok(fn());
  } catch (error) {
    return err(error);
  }
}

function resolveStorage(storage?: Storage): Storage {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) {
    throw new Error('Storage is unavailable');
  }
  return target;
}

export function safeGetStorageItem(key: string, storage?: Storage): Result<string | null, unknown> {
  return tryAccess(() => resolveStorage(storage).getItem(key));
}

export function safeSetStorageItem(key: string, value: string, storage?: Storage): Result<void, unknown> {
  return tryAccess(() => {
    resolveStorage(storage).setItem(key, value);
  });
}

export function safeRemoveStorageItem(key: string, storage?: Storage): Result<void, unknown> {
  return tryAccess(() => {
    resolveStorage(storage).removeItem(key);
  });
}

export function safeReadCookie(): Result<string, unknown> {
  return tryAccess(() => {
    if (typeof document === 'undefined') {
      throw new Error('Document is unavailable');
    }
    return document.cookie;
  });
}

export function safeWriteCookie(cookieString: string): Result<void, unknown> {
  return tryAccess(() => {
    if (typeof document === 'undefined') {
      throw new Error('Document is unavailable');
    }
    document.cookie = cookieString;
  });
}
