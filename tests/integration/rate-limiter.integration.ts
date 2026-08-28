import { RateLimiter } from '../../src/lib/rate-limiter';
import { redis } from '../../src/lib/redis';
import crypto from 'crypto';

describe('Hybrid Rate Limiter Integration Tests', () => {

  beforeEach(async () => {
    // Clean up any test rate limit keys in Redis before each test
    const keys = await redis.keys('rate_limit:test_*');
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  describe('Direct RateLimiter Module', () => {
    it('should allow requests under the limit and block on exceeding IP limit', async () => {
      const prefix = `test_ip_${Date.now()}`;
      const ip = '192.168.1.100';

      // 3 allowed requests
      for (let i = 0; i < 3; i++) {
        await expect(
          RateLimiter.check({ prefix, ip, ipLimit: 3, windowSeconds: 60 })
        ).resolves.not.toThrow();
      }

      // 4th request must throw RateLimitError
      await expect(
        RateLimiter.check({ prefix, ip, ipLimit: 3, windowSeconds: 60 })
      ).rejects.toThrow(/Muitas requisições originadas do seu IP/);
    });

    it('should allow requests under the limit and block on exceeding Identifier (Email) limit', async () => {
      const prefix = `test_id_${Date.now()}`;
      const email = `victim-${Date.now()}@test.com`;

      // 2 allowed requests with different IPs
      for (let i = 0; i < 2; i++) {
        await expect(
          RateLimiter.check({
            prefix,
            ip: `10.0.0.${i + 1}`,
            identifier: email,
            ipLimit: 10,
            identifierLimit: 2,
            windowSeconds: 60
          })
        ).resolves.not.toThrow();
      }

      // 3rd request with a completely new IP must still be blocked because email reached its limit
      await expect(
        RateLimiter.check({
          prefix,
          ip: '10.0.0.99',
          identifier: email,
          ipLimit: 10,
          identifierLimit: 2,
          windowSeconds: 60
        })
      ).rejects.toThrow(/Você atingiu o limite de tentativas para este e-mail/);
    });

    it('should successfully reset rate limits for a given identifier and IP', async () => {
      const prefix = `test_reset_${Date.now()}`;
      const email = `reset-${Date.now()}@test.com`;
      const ip = '10.0.0.50';

      // Hit the limit
      await RateLimiter.check({ prefix, ip, identifier: email, ipLimit: 1, identifierLimit: 1, windowSeconds: 60 });
      await expect(
        RateLimiter.check({ prefix, ip, identifier: email, ipLimit: 1, identifierLimit: 1, windowSeconds: 60 })
      ).rejects.toThrow();

      // Reset
      await RateLimiter.reset(prefix, email, ip);

      // Should be allowed again
      await expect(
        RateLimiter.check({ prefix, ip, identifier: email, ipLimit: 1, identifierLimit: 1, windowSeconds: 60 })
      ).resolves.not.toThrow();
    });

    it('should correctly return remaining TTL', async () => {
      const prefix = `test_ttl_${Date.now()}`;
      const email = `ttl-${Date.now()}@test.com`;

      await RateLimiter.check({ prefix, identifier: email, identifierLimit: 5, windowSeconds: 300 });
      const ttl = await RateLimiter.getRemainingTtl(prefix, 'id', email);

      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(300);
    });
  });
});
