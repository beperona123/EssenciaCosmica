// Unit test — no real Redis connection. `jwt.ts` calls `redis.get` for the
// JTI blocklist check; `null` (no active mock) matches what a real, fresh
// Redis key returns, so this preserves every test's existing behavior exactly.
// See openspec/specs/test-suite-integrity/spec.md.
jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    time: jest.fn(async () => {
      const ms = Date.now();
      return [String(Math.floor(ms / 1000)), String((ms % 1000) * 1000)];
    }),
  },
}));

import { signAccessToken, verifyAccessToken, revokeAccessTokensIssuedBefore, JwtPayload } from './jwt';
import { InfrastructureError } from '@/lib/errors';

const TEST_JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-with-at-least-32-chars';

const basePayload: JwtPayload = {
  userId: '123',
  role: 'CUSTOMER',
  firstName: 'Ana',
  authProvider: 'LOCAL',
};

describe('JWT Utilities', () => {
  it('signs and verifies a valid token', async () => {
    const token = await signAccessToken(basePayload);

    expect(typeof token).toBe('string');

    const verified = await verifyAccessToken(token, { audience: 'storefront' });
    expect(verified).toMatchObject(basePayload);
  });

  describe('realm audience', () => {
    it('signAccessToken(payload, "admin") sets aud: "admin"', async () => {
      const token = await signAccessToken(basePayload, 'admin');
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      expect(payload.aud).toBe('admin');
    });

    it('signAccessToken(payload, "storefront") sets aud: "storefront"', async () => {
      const token = await signAccessToken(basePayload, 'storefront');
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      expect(payload.aud).toBe('storefront');
    });

    it('verifyAccessToken(token, { audience: "storefront" }) rejects an admin token', async () => {
      const adminToken = await signAccessToken(basePayload, 'admin');
      const verified = await verifyAccessToken(adminToken, { audience: 'storefront' });
      expect(verified).toBeNull();
    });

    it('verifyAccessToken(token, { audience: "storefront" }) rejects a token with no aud', async () => {
      const { SignJWT } = await import('jose');
      const secret = new TextEncoder().encode(TEST_JWT_SECRET);
      const tokenWithoutAud = await new SignJWT({ ...basePayload })
        .setProtectedHeader({ alg: 'HS256' })
        .setJti(crypto.randomUUID())
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(secret);

      const verified = await verifyAccessToken(tokenWithoutAud, { audience: 'storefront' });
      expect(verified).toBeNull();
    });

    it('verifyAccessToken(token, { audience: "storefront" }) accepts a storefront token', async () => {
      const storefrontToken = await signAccessToken(basePayload, 'storefront');
      const verified = await verifyAccessToken(storefrontToken, { audience: 'storefront' });
      expect(verified).toMatchObject(basePayload);
    });

    it('verifyAccessToken(token, { audience: "admin" }) accepts an admin token and rejects a storefront token', async () => {
      const adminToken = await signAccessToken(basePayload, 'admin');
      const storefrontToken = await signAccessToken(basePayload, 'storefront');

      const verifiedAdmin = await verifyAccessToken(adminToken, { audience: 'admin' });
      expect(verifiedAdmin).toMatchObject(basePayload);

      const verifiedStorefront = await verifyAccessToken(storefrontToken, { audience: 'admin' });
      expect(verifiedStorefront).toBeNull();
    });
  });

  it('returns null for an invalid token', async () => {
    const verified = await verifyAccessToken('invalid.token.here', { audience: 'storefront' });
    expect(verified).toBeNull();
  });

  it('sets a jti claim on every signed token', async () => {
    const tokenA = await signAccessToken(basePayload);
    const tokenB = await signAccessToken(basePayload);

    // Decode without verifying (split the JWT manually) to inspect the payload
    const payloadA = JSON.parse(Buffer.from(tokenA.split('.')[1], 'base64url').toString());
    const payloadB = JSON.parse(Buffer.from(tokenB.split('.')[1], 'base64url').toString());

    expect(payloadA.jti).toBeDefined();
    expect(payloadB.jti).toBeDefined();
    expect(payloadA.jti).not.toBe(payloadB.jti); // Each token gets a unique JTI
  });

  it('returns null for a tampered signature', async () => {
    const token = await signAccessToken(basePayload);
    const [header, payload, _signature] = token.split('.');
    const tampered = `${header}.${payload}.invalidsignature`;

    const verified = await verifyAccessToken(tampered, { audience: 'storefront' });
    expect(verified).toBeNull();
  });

  it('returns null for an expired token', async () => {
    // Build a token with an already-past expiration time
    const { SignJWT } = await import('jose');
    const secret = new TextEncoder().encode(TEST_JWT_SECRET);
    const expired = await new SignJWT({ ...basePayload })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .setAudience('storefront')
      .sign(secret);

    const verified = await verifyAccessToken(expired, { audience: 'storefront' });
    expect(verified).toBeNull();
  });

  it('preserves optional isProfileComplete field', async () => {
    const payload: JwtPayload = { ...basePayload, isProfileComplete: true };
    const token = await signAccessToken(payload);
    const verified = await verifyAccessToken(token, { audience: 'storefront' });
    expect(verified?.isProfileComplete).toBe(true);
  });

  // `session-state-consistency` D1: public routes skip the Redis blocklist lookup.
  describe('blocklist check', () => {
    const { redis } = jest.requireMock('@/lib/redis') as { redis: { get: jest.Mock } };
    beforeEach(() => redis.get.mockReset().mockResolvedValue(null));

    it('rejects a blocklisted token by default', async () => {
      redis.get.mockResolvedValue('blocked');
      const token = await signAccessToken(basePayload);
      expect(await verifyAccessToken(token, { audience: 'storefront' })).toBeNull();
    });

    it('with checkBlocklist: false, verifies the signature without touching Redis', async () => {
      const token = await signAccessToken(basePayload);
      expect(await verifyAccessToken(token, { audience: 'storefront', checkBlocklist: false })).toMatchObject(basePayload);
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('with checkBlocklist: false, still rejects a bad signature', async () => {
      const token = await signAccessToken(basePayload);
      const [header, payload] = token.split('.');
      expect(await verifyAccessToken(`${header}.${payload}.forged`, { audience: 'storefront', checkBlocklist: false })).toBeNull();
    });
  });

  // auth "Credential changes end the account's other sessions": a credential
  // change refuses every access token of the account issued before it.
  describe('revoked-before bar', () => {
    const { redis } = jest.requireMock('@/lib/redis') as { redis: { get: jest.Mock; set: jest.Mock; time: jest.Mock } };
    const store = new Map<string, string>();
    // One clock for this replica and Redis, except where a test skews them.
    let now = 1_795_000_000_000;
    let replicaSkewMs = 0;

    beforeEach(() => {
      store.clear();
      replicaSkewMs = 0;
      redis.get.mockReset().mockImplementation(async (key: string) => store.get(key) ?? null);
      redis.set.mockReset().mockImplementation(async (key: string, value: string) => {
        store.set(key, value);
        return 'OK';
      });
      // ioredis TIME: [seconds, microseconds] as strings.
      redis.time.mockReset().mockImplementation(async () => [String(Math.floor(now / 1000)), String((now % 1000) * 1000)]);
      jest.spyOn(Date, 'now').mockImplementation(() => now + replicaSkewMs);
    });

    afterEach(() => jest.restoreAllMocks());

    it('stores the bar for the access-token lifetime plus a minute', async () => {
      await revokeAccessTokensIssuedBefore('123');
      expect(redis.set).toHaveBeenCalledWith('auth:revoked_before:123', String(now / 1000), 'EX', 960);
    });

    it('refuses a token issued one millisecond before the bar, and accepts one issued after it', async () => {
      const before = await signAccessToken(basePayload);
      now += 1;
      await revokeAccessTokensIssuedBefore('123');
      now += 1;
      const after = await signAccessToken(basePayload);

      expect(await verifyAccessToken(before, { audience: 'storefront' })).toBeNull();
      expect(await verifyAccessToken(after, { audience: 'storefront' })).toMatchObject(basePayload);
    });

    it('orders tokens and the bar by one clock (Redis), not by each replica\'s own', async () => {
      // A refresh signs on a replica running 30 ms fast; 10 ms later (real time)
      // the password change revokes on a replica with an accurate clock.
      replicaSkewMs = 30;
      const signedOnFastReplica = await signAccessToken(basePayload);
      now += 10;
      replicaSkewMs = 0;
      await revokeAccessTokensIssuedBefore('123');

      expect(await verifyAccessToken(signedOnFastReplica, { audience: 'storefront' })).toBeNull();
    });

    it('expires a token 15 minutes after its Redis-clock iat, so the bar (15 min + 1) outlives it on any replica', async () => {
      replicaSkewMs = 120_000; // a replica two minutes fast
      const token = await signAccessToken(basePayload);
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      expect(payload.exp - payload.iat).toBeGreaterThan(899);
      expect(payload.exp - payload.iat).toBeLessThanOrEqual(900);
      expect(payload.iat).toBeCloseTo(now / 1000, 3);
    });

    it('keeps exp a whole second when the Redis clock has microseconds, so logout can block the jti with an integer EX', async () => {
      now = 1_795_000_000_250; // 250 ms into the second
      const token = await signAccessToken(basePayload);
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      expect(Number.isInteger(payload.exp)).toBe(true);
    });

    it('a Redis failure is logged, not thrown: the change it follows has already committed', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      redis.set.mockRejectedValueOnce(new Error('redis down'));
      await expect(revokeAccessTokensIssuedBefore('123')).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledTimes(1);
    });

    it('leaves other accounts\' tokens alone', async () => {
      const other = await signAccessToken({ ...basePayload, userId: '456' });
      now += 1;
      await revokeAccessTokensIssuedBefore('123');
      expect(await verifyAccessToken(other, { audience: 'storefront' })).toMatchObject({ userId: '456' });
    });

    it('with checkBlocklist: false (public routes, D1) the bar is not read', async () => {
      const before = await signAccessToken(basePayload);
      now += 1;
      await revokeAccessTokensIssuedBefore('123');
      expect(await verifyAccessToken(before, { audience: 'storefront', checkBlocklist: false })).toMatchObject(basePayload);
    });
  });

  describe('JWT_SECRET configuration requirement', () => {
    const originalSecret = process.env.JWT_SECRET;

    afterEach(() => {
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    });

    it('throws InfrastructureError naming JWT_SECRET on signAccessToken when unset', async () => {
      delete process.env.JWT_SECRET;
      await expect(signAccessToken(basePayload)).rejects.toThrow(InfrastructureError);
      await expect(signAccessToken(basePayload)).rejects.toThrow(/JWT_SECRET/);
    });

    it('throws InfrastructureError naming JWT_SECRET on signAccessToken when shorter than 32 chars', async () => {
      process.env.JWT_SECRET = 'too-short-secret';
      await expect(signAccessToken(basePayload)).rejects.toThrow(InfrastructureError);
      await expect(signAccessToken(basePayload)).rejects.toThrow(/JWT_SECRET/);
    });

    it('throws InfrastructureError naming JWT_SECRET on verifyAccessToken when unset or too short', async () => {
      const token = await signAccessToken(basePayload);
      delete process.env.JWT_SECRET;
      await expect(verifyAccessToken(token, { audience: 'storefront' })).rejects.toThrow(InfrastructureError);
      await expect(verifyAccessToken(token, { audience: 'storefront' })).rejects.toThrow(/JWT_SECRET/);

      process.env.JWT_SECRET = 'short';
      await expect(verifyAccessToken(token, { audience: 'storefront' })).rejects.toThrow(InfrastructureError);
    });
  });
});
