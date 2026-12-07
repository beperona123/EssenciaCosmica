import { redact } from './redact';

/**
 * `redact()` runs on every log line and serialized error (`src/lib/log.ts`).
 * `EMAIL_PATTERN` and `JWT_PATTERN` must stay linear in input length so a long
 * hostile string cannot block the Node event loop (`fix-redact-quadratic-regex`).
 */
const FULL_LENGTH = 40_000;
const SMALL_LENGTH = FULL_LENGTH / 4;
const SAMPLES = 7;
const SEEDS = ['a.', '9', 'eyJ'] as const;

function repeatToLength(seed: string, length: number): string {
  return seed.repeat(Math.ceil(length / seed.length)).slice(0, length);
}

function millis(run: () => void): number {
  const start = process.hrtime.bigint();
  run();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

describe('redact — regex patterns stay linear on hostile text', () => {
  const control = repeatToLength('! ', FULL_LENGTH);

  beforeAll(() => {
    redact(control.slice(0, 200));
    for (const seed of SEEDS) {
      redact(repeatToLength(seed, 200));
    }
  });

  it.each(SEEDS)(
    '40k string of %j stays bounded against control and scales linearly across a 4x size step',
    (seed) => {
      const small = repeatToLength(seed, SMALL_LENGTH);
      const full = repeatToLength(seed, FULL_LENGTH);

      const controlSamples: number[] = [];
      const smallSamples: number[] = [];
      const fullSamples: number[] = [];

      // Interleave control, small, and full runs so a GC pause or noisy runner affects all three alike.
      for (let i = 0; i < SAMPLES; i += 1) {
        controlSamples.push(millis(() => redact(control)));
        smallSamples.push(millis(() => redact(small)));
        fullSamples.push(millis(() => redact(full)));
      }

      const controlMs = median(controlSamples);
      const smallMs = median(smallSamples);
      const fullMs = median(fullSamples);

      expect(fullMs).toBeLessThan(50);
      expect(fullMs / Math.max(controlMs, 1)).toBeLessThan(25);
      expect(fullMs / Math.max(smallMs, 1)).toBeLessThan(8);
    }
  );
});
