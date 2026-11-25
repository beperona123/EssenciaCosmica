/**
 * In-process "one line per key per window" throttle for log lines an unauthenticated caller can trigger at will
 * (`fix-webhook-ignore-logging`: a refused call on a webhook or cron route). The first line of a window is
 * written; repeats are only counted, and the next window's line reports the count.
 *
 * Memory is bounded: at most `maxKeys` entries, one of them reserved for a shared overflow key that every
 * further key falls back to, and keys are truncated, so a flood of distinct paths cannot grow the map. A
 * count held by an entry dropped to make room is added to the next line written, so it is not lost. Each
 * replica throttles on its own (no shared store on purpose: a log line is not worth a Redis round-trip).
 */

const MAX_KEY_LENGTH = 200;
const OVERFLOW_KEY = '\u0000overflow';

export type ThrottleVerdict = { emit: false } | { emit: true; suppressed: number };

interface Entry {
  windowStart: number;
  suppressed: number;
}

export interface LogThrottle {
  /** Whether a line for `key` may be written now, and how many were held back since the last one. */
  admit(key: string, now?: number): ThrottleVerdict;
  /** Number of tracked keys, the overflow key included (never above `maxKeys`). */
  size(): number;
  reset(): void;
}

export function createLogThrottle({ windowMs, maxKeys }: { windowMs: number; maxKeys: number }): LogThrottle {
  const entries = new Map<string, Entry>();
  // Held-back counts of entries dropped to make room: reported on the next line, not lost.
  let carried = 0;

  const isExpired = (entry: Entry, now: number) => now < entry.windowStart || now - entry.windowStart >= windowMs;

  function purgeExpired(now: number): void {
    for (const [key, entry] of entries) {
      if (!isExpired(entry, now)) continue;
      carried += entry.suppressed;
      entries.delete(key);
    }
  }

  return {
    admit(rawKey, now = Date.now()) {
      let key = rawKey.slice(0, MAX_KEY_LENGTH);
      let entry = entries.get(key);
      // One slot is kept for the overflow key, so the map never exceeds `maxKeys`.
      if (!entry && entries.size >= maxKeys - 1) {
        purgeExpired(now);
        if (entries.size >= maxKeys - 1) {
          key = OVERFLOW_KEY;
          entry = entries.get(key);
        }
      }
      if (!entry || isExpired(entry, now)) {
        const suppressed = (entry?.suppressed ?? 0) + carried;
        carried = 0;
        entries.set(key, { windowStart: now, suppressed: 0 });
        return { emit: true, suppressed };
      }
      entry.suppressed += 1;
      return { emit: false };
    },
    size: () => entries.size,
    reset: () => {
      entries.clear();
      carried = 0;
    },
  };
}
