import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_SESSION_TTL_DAYS,
  REFRESH_SESSION_TTL_MS,
  REFRESH_SESSION_TTL_SECONDS,
  computeSessionExpiresAt,
  remainingSessionMaxAgeSeconds,
} from './sessionConfig';

describe('sessionConfig', () => {
  it('defines consistent access (15m) and absolute refresh (7d) TTL constants', () => {
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(15 * 60);
    expect(REFRESH_SESSION_TTL_DAYS).toBe(7);
    expect(REFRESH_SESSION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    expect(REFRESH_SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('computeSessionExpiresAt returns a Date 7 days ahead of now', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    const expiresAt = computeSessionExpiresAt(now);
    expect(expiresAt.toISOString()).toBe('2026-12-17T12:00:00.000Z');
  });

  it('remainingSessionMaxAgeSeconds returns floored remaining whole seconds for a future timestamp', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    const expiresAt = new Date('2026-12-17T12:00:00.900Z');
    expect(remainingSessionMaxAgeSeconds(expiresAt, now)).toBe(2 * 24 * 60 * 60);
  });

  it('remainingSessionMaxAgeSeconds accepts ISO string timestamps', () => {
    const now = new Date('2026-12-17T11:59:00.000Z');
    expect(remainingSessionMaxAgeSeconds('2026-12-17T12:00:00.000Z', now)).toBe(60);
  });

  it('remainingSessionMaxAgeSeconds clamps to 0 for past or equal timestamps', () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    expect(remainingSessionMaxAgeSeconds(now, now)).toBe(0);
    expect(remainingSessionMaxAgeSeconds(new Date('2026-12-16T00:00:00.000Z'), now)).toBe(0);
  });
});
