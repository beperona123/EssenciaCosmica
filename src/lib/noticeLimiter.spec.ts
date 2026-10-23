import { NoticeLimiter } from './noticeLimiter';
import { redis } from '@/lib/redis';

jest.mock('@/lib/redis', () => ({ redis: { set: jest.fn(), del: jest.fn() } }));

const mockSet = redis.set as jest.Mock;

describe('NoticeLimiter.shouldSend', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends when the hourly key was set (SET NX EX 3600)', async () => {
    mockSet.mockResolvedValue('OK');
    await expect(NoticeLimiter.shouldSend('google_account_password_attempt', 'a@b.com')).resolves.toBe(true);
    expect(mockSet).toHaveBeenCalledWith(expect.stringMatching(/^notice:google_account_password_attempt:[0-9a-f]{64}$/), '1', 'EX', 3600, 'NX');
  });

  it('does not send when a notice already went out within the hour', async () => {
    mockSet.mockResolvedValue(null);
    await expect(NoticeLimiter.shouldSend('password_account_google_attempt', 'a@b.com')).resolves.toBe(false);
  });

  it('keeps the plain email out of the key and separates kinds and emails', async () => {
    mockSet.mockResolvedValue('OK');
    await NoticeLimiter.shouldSend('admin_account_storefront_attempt', 'a@b.com');
    await NoticeLimiter.shouldSend('admin_account_storefront_attempt', 'c@d.com');
    await NoticeLimiter.shouldSend('password_account_google_attempt', 'a@b.com');
    const keys = mockSet.mock.calls.map((c) => c[0] as string);
    expect(new Set(keys).size).toBe(3);
    expect(keys.join()).not.toContain('a@b.com');
  });

  it('normalizes the email so casing cannot bypass the limit', async () => {
    mockSet.mockResolvedValue('OK');
    await NoticeLimiter.shouldSend('admin_account_storefront_attempt', 'A@B.com ');
    await NoticeLimiter.shouldSend('admin_account_storefront_attempt', 'a@b.com');
    expect(mockSet.mock.calls[0][0]).toBe(mockSet.mock.calls[1][0]);
  });

  it('release deletes the same key shouldSend set', async () => {
    mockSet.mockResolvedValue('OK');
    await NoticeLimiter.shouldSend('admin_account_storefront_attempt', 'a@b.com');
    await NoticeLimiter.release('admin_account_storefront_attempt', 'A@b.com');
    expect(redis.del).toHaveBeenCalledWith(mockSet.mock.calls[0][0]);
  });
});
