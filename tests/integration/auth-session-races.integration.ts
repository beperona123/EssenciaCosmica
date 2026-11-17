/**
 * `session-state-consistency` D8 — the session-refresh race conditions, forced
 * deterministically against real Postgres + Redis.
 *
 * `Promise.all` alone is not enough: locally the calls tend to serialize, which
 * hid a non-atomic rotation (D4). `refreshSession` writes the grace key
 * (`auth:refresh_grace:<hash>`) between reading the session and swapping it, so
 * a spy on that `SET` is a precise barrier: a refresh held there has read the
 * pre-rotation state and not written anything yet.
 */
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { AuthorizationError } from '@/lib/errors';

const GRACE_PREFIX = 'auth:refresh_grace:';
const graceKeyFor = (token: string) => `${GRACE_PREFIX}${AuthService.hashValue(token)}`;

type RedisSet = typeof redis.set;
// `jest` isn't an ambient global under this ESM integration config (see
// shipping-quote.integration.ts), so the barrier monkey-patches `redis.set`
// and `afterEach` restores it.
const ORIGINAL_SET: RedisSet = redis.set;

/**
 * Holds grace-key writes at a barrier.
 * - `holdUntil(n)`: every refresh waits until `n` have arrived, then all proceed.
 * - `holdFirst()`: only the first arrival waits, until `release()`; later ones pass.
 */
function graceWriteBarrier() {
  const originalSet = ORIGINAL_SET.bind(redis) as (...args: unknown[]) => Promise<unknown>;
  let arrived = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let signalFirstArrival: () => void = () => {};
  const firstArrival = new Promise<void>((resolve) => { signalFirstArrival = resolve; });

  const install = (shouldWait: (arrival: number) => boolean, parties = Infinity) => {
    redis.set = (async (...args: unknown[]) => {
      if (String(args[0]).startsWith(GRACE_PREFIX)) {
        arrived += 1;
        const arrival = arrived;
        if (arrival === 1) signalFirstArrival();
        if (arrived >= parties) release();
        if (shouldWait(arrival)) await gate;
      }
      return originalSet(...args);
    }) as unknown as RedisSet;
  };

  return {
    holdUntil: (parties: number) => install(() => true, parties),
    holdFirst: () => install((arrival) => arrival === 1),
    firstArrival,
    release: () => release(),
  };
}

let userSeq = 0;
async function registerBuyer() {
  userSeq += 1;
  const email = `race-${Date.now()}-${userSeq}@test.com`;
  await redis.set(`register_token:race-token`, email, 'EX', 1800);
  const { refreshToken } = await AuthService.register({
    agreeToTerms: true as const,
    email, password: 'password123', name: 'Race Buyer', phone: '11999999999',
    address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'W' },
  }, 'race-token');
  return refreshToken;
}

const sessions = () => db.orm.public.Session.all();

describe('session refresh race conditions (forced interleavings)', () => {
  afterEach(() => {
    redis.set = ORIGINAL_SET;
  });

  it('N refreshes that all read before any writes rotate exactly once', async () => {
    const token = await registerBuyer();
    const N = 5;
    graceWriteBarrier().holdUntil(N);

    const results = await Promise.all(
      Array.from({ length: N }, () => AuthService.refreshSession(token, '127.0.0.1')),
    );

    for (const result of results) expect(result.accessToken).toEqual(expect.any(String));
    const winners = results.filter((result) => result.refreshToken !== undefined);
    expect(winners).toHaveLength(1);
    const [session] = await sessions();
    expect(session.refreshTokenHash).toBe(AuthService.hashValue(winners[0].refreshToken!));
  });

  it("a losing refresh does not extend the winner's grace window", async () => {
    const token = await registerBuyer();
    const barrier = graceWriteBarrier();
    barrier.holdFirst();

    // A reads the session, then is held before writing anything.
    const loser = AuthService.refreshSession(token, '127.0.0.1');
    await barrier.firstArrival;
    // B runs to completion and wins the rotation.
    const winner = await AuthService.refreshSession(token, '127.0.0.1');
    expect(winner.refreshToken).toEqual(expect.any(String));
    // Simulate 25 s of the 30 s window having elapsed.
    await redis.expire(graceKeyFor(token), 5);

    barrier.release();
    const lost = await loser;

    expect(lost.refreshToken).toBeUndefined();
    expect(lost.accessToken).toEqual(expect.any(String));
    expect(await redis.ttl(graceKeyFor(token))).toBeLessThanOrEqual(5);
  });

  it('a late refresh within the grace window gets an access token only; past it, it is refused', async () => {
    const token = await registerBuyer();
    const { refreshToken: winnerToken } = await AuthService.refreshSession(token, '127.0.0.1');

    const late = await AuthService.refreshSession(token, '127.0.0.1');
    expect(late.accessToken).toEqual(expect.any(String));
    expect(late.refreshToken).toBeUndefined();
    const [session] = await sessions();
    expect(session.refreshTokenHash).toBe(AuthService.hashValue(winnerToken!));

    await redis.del(graceKeyFor(token)); // the 30 s TTL lapses
    await expect(AuthService.refreshSession(token, '127.0.0.1')).rejects.toThrow(AuthorizationError);
  });

  it('a refresh held mid-flight while logout completes is refused, and the session stays revoked', async () => {
    const token = await registerBuyer();
    const barrier = graceWriteBarrier();
    barrier.holdFirst();

    const inFlight = AuthService.refreshSession(token, '127.0.0.1');
    await barrier.firstArrival; // it has read the live session
    await AuthService.logout(undefined, token);
    barrier.release();

    await expect(inFlight).rejects.toThrow(AuthorizationError);
    expect(await sessions()).toHaveLength(0);
    // Nor can the token be exchanged afterwards (the re-armed grace key points nowhere).
    await expect(AuthService.refreshSession(token, '127.0.0.1')).rejects.toThrow(AuthorizationError);
  });

  it('a logout presenting a just-rotated token revokes the session; neither token works after', async () => {
    const token = await registerBuyer();
    const { refreshToken: newToken } = await AuthService.refreshSession(token, '127.0.0.1');

    // The browser's logout raced the rotation and still carried the old token.
    await AuthService.logout(undefined, token);

    expect(await sessions()).toHaveLength(0);
    expect(await redis.get(graceKeyFor(token))).toBeNull();
    await expect(AuthService.refreshSession(token, '127.0.0.1')).rejects.toThrow(AuthorizationError);
    await expect(AuthService.refreshSession(newToken!, '127.0.0.1')).rejects.toThrow(AuthorizationError);
  });

  it('after a plain logout, the refresh token cannot be exchanged', async () => {
    const token = await registerBuyer();

    await AuthService.logout(undefined, token);

    expect(await sessions()).toHaveLength(0);
    await expect(AuthService.refreshSession(token, '127.0.0.1')).rejects.toThrow(AuthorizationError);
  });
});
