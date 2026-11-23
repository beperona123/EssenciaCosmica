import type { Event } from '@sentry/nextjs';
import { scrubEvent } from './scrub';

/**
 * The scrubber runs on every event, on whatever text an attacker can put in an
 * error message. The session-pair pass (`redactSessionPairs`) must stay linear in the
 * length of the text. The patterns of `redact()` (`src/lib/redact.ts`) are NOT linear:
 * the e-mail and JWT ones are quadratic on long runs (`fix-redact-quadratic-regex`), and
 * here they are only bounded by MAX_STRING, so a string at the cap costs about 7-10 ms.
 * These tests therefore catch the session pass going super-linear, not a linear whole.
 */
const MAX_STRING = 4096;
const SEEDS = ['session.', 'a.', 'a-', 'sid-', 'session=', 'csrf', 'cookie.', 'x=', '.', '-', '=', 'a='];

function hostile(seed: string, length: number, finalEquals: boolean): string {
  const text = seed.repeat(Math.ceil(length / seed.length)).slice(0, length);
  return finalEquals ? `${text.slice(0, -1)}=` : text;
}

function millis(run: () => void): number {
  const start = process.hrtime.bigint();
  run();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function scrubText(text: string): void {
  scrubEvent({ message: text } as Event);
}

function best(run: () => void, trials = 5): number {
  return Math.min(...Array.from({ length: trials }, () => millis(run)));
}

describe('scrubEvent — patterns stay linear on hostile text', () => {
  const cases = SEEDS.flatMap((seed) => [false, true].map((eq) => [seed, eq] as const));

  // Measured (best of 3, this container): about 7-10 ms per string at the cap with the linear pass; the
  // old backtracking pass took 334-419 ms. 150 ms leaves room for a loaded gate and still fails the old one.
  it.each(cases)('one string at the cap, seed %j, final "=" %s, is scrubbed in under 150 ms', (seed, eq) => {
    const text = hostile(seed, MAX_STRING, eq);
    scrubText(text.slice(0, 200)); // warm up the regex engine
    expect(best(() => scrubText(text), 3)).toBeLessThan(150);
  });

  // Measured: 0.38 s with the linear pass, 16.6 s with the old one.
  it('a whole event at the character budget is scrubbed in under 4 s', () => {
    const chunks = Array.from({ length: 60 }, () => hostile('session.', MAX_STRING, false));
    const event: Event = { message: 'x', extra: { chunks } };
    scrubEvent(event);
    expect(millis(() => scrubEvent(event))).toBeLessThan(4000);
  });

  it('a session keyword costs no more than the same text without one', () => {
    // The control has the same shape and length, so every other pattern costs the same on both.
    const hostileText = hostile('session.', MAX_STRING, false);
    const control = hostile('abcdefg.', MAX_STRING, false);
    const loop = (text: string) => () => {
      for (let i = 0; i < 10; i += 1) scrubText(text);
    };
    scrubText(control);
    expect(best(loop(hostileText)) / Math.max(best(loop(control)), 0.05)).toBeLessThan(3);
  });
});
