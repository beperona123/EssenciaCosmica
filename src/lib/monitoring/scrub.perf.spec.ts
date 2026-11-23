import type { Event } from '@sentry/nextjs';
import { scrubEvent } from './scrub';

/**
 * The scrubber runs on every event, on whatever text an attacker can put in an
 * error message. Each pattern must stay linear in the length of the text.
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

  it.each(cases)('one string at the cap, seed %j, final "=" %s, is scrubbed in well under 50 ms', (seed, eq) => {
    const text = hostile(seed, MAX_STRING, eq);
    scrubText(text.slice(0, 200)); // warm up the regex engine
    expect(best(() => scrubText(text), 3)).toBeLessThan(50);
  });

  it('a whole event at the character budget is scrubbed in under 1.5 s', () => {
    const chunks = Array.from({ length: 60 }, () => hostile('session.', MAX_STRING, false));
    const event = { message: 'x', extra: { chunks } } as unknown as Event;
    scrubEvent(event);
    expect(millis(() => scrubEvent(event))).toBeLessThan(1500);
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

  it('doubling the text does not multiply the time by more than 5', () => {
    // The other patterns are quadratic on long runs, bounded by MAX_STRING, so a double costs about 4;
    // the cubic session pattern made it about 7.6.
    const small = hostile('session.', 2048, false);
    const large = hostile('session.', 4096, false);
    const loop = (text: string) => () => {
      for (let i = 0; i < 20; i += 1) scrubText(text);
    };
    scrubText(small);
    const ratio = best(loop(large)) / Math.max(best(loop(small)), 0.05);
    expect(ratio).toBeLessThan(5);
  });
});
