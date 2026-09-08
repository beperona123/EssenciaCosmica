import { useCallback, useRef, useState } from 'react';

/**
 * Single-fire guard for an asynchronous action.
 *
 * `run(fn)` invokes `fn` only when no earlier `run` is still in flight; a call
 * made while one is pending is a no-op that resolves to `undefined`. `pending`
 * is `true` for the duration of the awaited `fn` and clears on both fulfilment
 * and rejection.
 *
 * Use it to guard a control a user could double-tap into firing a duplicate
 * reservation, e-mail, order, or mutation — disable the element with `pending`,
 * or pass `pending` straight to `<Button isLoading>`.
 */
export function useAsyncGuard(): {
  pending: boolean;
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
} {
  const [pending, setPending] = useState(false);
  // A ref makes the guard synchronous: two calls in the same tick can't both
  // pass a `pending` state check before React has re-rendered.
  const pendingRef = useRef(false);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (pendingRef.current) return undefined;
    pendingRef.current = true;
    setPending(true);
    try {
      return await fn();
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }, []);

  return { pending, run };
}
