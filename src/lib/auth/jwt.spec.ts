// Unit test — no real Redis connection. `jwt.ts` calls `redis.get` for the
// JTI blocklist check; `null` (no active mock) matches what a real, fresh
// Redis key returns, so this preserves every test's existing behavior exactly.
// See openspec/specs/test-suite-integrity/spec.md.
jest.mock('@/lib/redis', () => ({
  redis: { get: jest.fn().mockResolvedValue(null) },
}));

import { signAccessToken, verifyAccessToken, JwtPayload } from './jwt';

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
      const secret = new TextEncoder().encode(
        process.env.JWT_SECRET || 'super-secret-default-key-for-dev',
      );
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
    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET || 'super-secret-default-key-for-dev',
    );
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
});
