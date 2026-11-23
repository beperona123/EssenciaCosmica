import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import util from 'node:util';
import {
  DisallowedDnsLookupError,
  buildAllowedDnsHosts,
  consumeDisallowedDnsLookups,
} from './dnsGuard';

describe('integration DNS lookup guard', () => {
  it('rejects non-local hosts via dns.promises.lookup with a named error naming host and test', async () => {
    await expect(dns.promises.lookup('test-bucket.s3.us-east-1.amazonaws.com')).rejects.toThrow(
      DisallowedDnsLookupError,
    );
    const recorded = consumeDisallowedDnsLookups();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toBeInstanceOf(DisallowedDnsLookupError);
    expect(recorded[0].name).toBe('DisallowedDnsLookupError');
    expect(recorded[0].host).toBe('test-bucket.s3.us-east-1.amazonaws.com');
    expect(recorded[0].message).toContain('test-bucket.s3.us-east-1.amazonaws.com');
    expect(recorded[0].message).toContain('rejects non-local hosts via dns.promises.lookup');
  });

  it('rejects non-local hosts via node:dns/promises and util.promisify(dns.lookup)', async () => {
    await expect(dnsPromises.lookup('blocked.s3.amazonaws.com')).rejects.toThrow(DisallowedDnsLookupError);
    await expect(util.promisify(dns.lookup)('another.example.com')).rejects.toThrow(DisallowedDnsLookupError);

    const recorded = consumeDisallowedDnsLookups();
    expect(recorded.map((err) => err.host)).toEqual([
      'blocked.s3.amazonaws.com',
      'another.example.com',
    ]);
  });

  it('rejects non-local hosts via callback dns.lookup with a named error', async () => {
    const err = await new Promise<Error | null>((resolve) => {
      dns.lookup('example.com', (lookupErr) => resolve(lookupErr));
    });

    expect(err).toBeInstanceOf(DisallowedDnsLookupError);
    expect(err?.name).toBe('DisallowedDnsLookupError');
    expect(err?.message).toContain('example.com');
    expect(consumeDisallowedDnsLookups()).toHaveLength(1);
  });

  it('allows loopback hosts and hosts configured in DATABASE_URL and REDIS_URL', async () => {
    const dbHost = new URL(process.env.DATABASE_URL!).hostname;
    const redisHost = new URL(process.env.REDIS_URL!).hostname;

    await expect(dns.promises.lookup('localhost')).resolves.toMatchObject({
      address: expect.any(String),
    });
    await expect(dns.promises.lookup('127.0.0.1')).resolves.toMatchObject({
      address: '127.0.0.1',
    });
    await expect(dns.promises.lookup('::1')).resolves.toMatchObject({
      address: '::1',
    });
    await expect(dns.promises.lookup(dbHost)).resolves.toMatchObject({
      address: expect.any(String),
    });
    await expect(dns.promises.lookup(redisHost)).resolves.toMatchObject({
      address: expect.any(String),
    });

    expect(consumeDisallowedDnsLookups()).toEqual([]);
  });

  it('builds the allowlist dynamically from arbitrary DATABASE_URL and REDIS_URL env values', () => {
    const allowed = buildAllowedDnsHosts({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@pg-worktree-slot.internal:5432/testdb_slot',
      REDIS_URL: 'redis://redis-worktree-slot.internal:6379/4',
    });

    expect(allowed.has('pg-worktree-slot.internal')).toBe(true);
    expect(allowed.has('redis-worktree-slot.internal')).toBe(true);
    expect(allowed.has('localhost')).toBe(true);
    expect(allowed.has('127.0.0.1')).toBe(true);
    expect(allowed.has('::1')).toBe(true);
    expect(allowed.has('test-bucket.s3.us-east-1.amazonaws.com')).toBe(false);
  });
});
