import { redact } from './redact';

/**
 * `redact()` runs on every log line and serialized error (`src/lib/log.ts`).
 * `EMAIL_PATTERN` and `JWT_PATTERN` must stay linear in input length so a long
 * hostile string cannot block the Node event loop (`fix-redact-quadratic-regex`).
 */
const LENGTH = 40_000;
const SEEDS = ['a.', '9', 'eyJ'] as const;

function repeatToLength(seed: string, length: number): string {
  return seed.repeat(Math.ceil(length / seed.length)).slice(0, length);
}

function millis(run: () => void): number {
  const start = process.hrtime.bigint();
  run();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function best(run: () => void, trials = 3): number {
  return Math.min(...Array.from({ length: trials }, () => millis(run)));
}

describe('redact — regex patterns stay linear on hostile text', () => {
  const control = repeatToLength('! ', LENGTH);

  beforeAll(() => {
    redact(control.slice(0, 200));
    for (const seed of SEEDS) {
      redact(repeatToLength(seed, 200));
    }
  });

  it.each(SEEDS)(
    '40k string of %j stays bounded against control and scales linearly when doubled',
    (seed) => {
      const half = repeatToLength(seed, LENGTH / 2);
      const full = repeatToLength(seed, LENGTH);

      const controlMs = best(() => redact(control));
      const halfMs = best(() => redact(half));
      const fullMs = best(() => redact(full));

      expect(fullMs).toBeLessThan(50);
      expect(fullMs / Math.max(controlMs, 1)).toBeLessThan(25);
      expect(fullMs / Math.max(halfMs, 1)).toBeLessThan(2.8);
    }
  );
});
