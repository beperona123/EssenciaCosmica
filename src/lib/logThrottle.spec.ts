/**
 * `fix-webhook-ignore-logging` — the in-process throttle behind the refused-call warning: one line per key per
 * window, the count of what it held back on the next line, and a hard bound on the memory it may use.
 */
import { createLogThrottle } from './logThrottle';

const WINDOW = 60_000;

describe('createLogThrottle', () => {
  it('admits the first call, holds back the repeats and reports their count on the next window', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 10 });

    expect(throttle.admit('k', 0)).toEqual({ emit: true, suppressed: 0 });
    expect(throttle.admit('k', 1_000)).toEqual({ emit: false });
    expect(throttle.admit('k', 59_999)).toEqual({ emit: false });
    expect(throttle.admit('k', WINDOW)).toEqual({ emit: true, suppressed: 2 });
    expect(throttle.admit('k', WINDOW + 1)).toEqual({ emit: false });
    expect(throttle.admit('k', 2 * WINDOW)).toEqual({ emit: true, suppressed: 1 });
  });

  it('keeps each key in its own window', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 10 });

    expect(throttle.admit('a', 0).emit).toBe(true);
    expect(throttle.admit('b', 10).emit).toBe(true);
    expect(throttle.admit('a', 20).emit).toBe(false);
    expect(throttle.admit('b', 30).emit).toBe(false);
  });

  it('shares one overflow key once the map is full, so memory stays bounded', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 4 });

    const verdicts = Array.from({ length: 50 }, (_, i) => throttle.admit(`key-${i}`, 0).emit);

    // maxKeys - 1 own keys, plus the one shared overflow key.
    expect(verdicts.filter(Boolean)).toHaveLength(4);
    expect(throttle.size()).toBeLessThanOrEqual(4);
    // The overflow key reports what it held back when its window ends.
    expect(throttle.admit('key-new', WINDOW)).toEqual({ emit: true, suppressed: 46 });
  });

  it('frees expired keys when full, so a later burst of new keys is logged again', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 4 });
    for (let i = 0; i < 10; i++) throttle.admit(`old-${i}`, 0);

    // The 6 calls the shared overflow key held back are carried onto this line, not lost with the purge.
    expect(throttle.admit('fresh', 2 * WINDOW)).toEqual({ emit: true, suppressed: 6 });
    expect(throttle.size()).toBeLessThanOrEqual(4);
  });

  it('truncates a very long key instead of storing it whole', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 4 });

    expect(throttle.admit('x'.repeat(5_000), 0).emit).toBe(true);
    expect(throttle.admit('x'.repeat(5_000) + 'y', 1).emit).toBe(false);
  });

  it('treats a clock that went backwards as a new window', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 4 });
    throttle.admit('k', 1_000_000);

    expect(throttle.admit('k', 5)).toEqual({ emit: true, suppressed: 0 });
  });

  it('reset forgets every key', () => {
    const throttle = createLogThrottle({ windowMs: WINDOW, maxKeys: 4 });
    throttle.admit('k', 0);
    throttle.reset();

    expect(throttle.admit('k', 1).emit).toBe(true);
    expect(throttle.size()).toBe(1);
  });
});
