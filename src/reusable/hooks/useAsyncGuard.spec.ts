import { act, renderHook, waitFor } from '@testing-library/react';
import { useAsyncGuard } from './useAsyncGuard';

/** A promise plus its resolve/reject handles, so a test controls when it settles. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useAsyncGuard', () => {
  it('ignores a second run() while the first is still pending', async () => {
    const { result } = renderHook(() => useAsyncGuard());
    const first = deferred<string>();
    const fnA = jest.fn(() => first.promise);
    const fnB = jest.fn(() => Promise.resolve('B'));

    let pA: Promise<string | undefined>;
    let pB: Promise<string | undefined>;
    act(() => {
      pA = result.current.run(fnA);
      pB = result.current.run(fnB);
    });

    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnB).not.toHaveBeenCalled();
    await expect(pB!).resolves.toBeUndefined();

    await act(async () => {
      first.resolve('A');
      await pA!;
    });
    await expect(pA!).resolves.toBe('A');
  });

  it('toggles pending true for the duration and false on resolve', async () => {
    const { result } = renderHook(() => useAsyncGuard());
    const d = deferred<void>();

    expect(result.current.pending).toBe(false);

    let p: Promise<void | undefined>;
    act(() => {
      p = result.current.run(() => d.promise);
    });
    await waitFor(() => expect(result.current.pending).toBe(true));

    await act(async () => {
      d.resolve();
      await p!;
    });
    expect(result.current.pending).toBe(false);
  });

  it('clears pending when the action rejects, and allows a later run', async () => {
    const { result } = renderHook(() => useAsyncGuard());

    await act(async () => {
      await expect(result.current.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    });
    expect(result.current.pending).toBe(false);

    const after = jest.fn(() => Promise.resolve('ok'));
    await act(async () => {
      await expect(result.current.run(after)).resolves.toBe('ok');
    });
    expect(after).toHaveBeenCalledTimes(1);
  });
});
