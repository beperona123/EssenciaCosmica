import { AuthService } from './auth.service';
import { redis } from '@/lib/redis';

jest.mock('@/lib/redis', () => ({
  redis: {
    incr: jest.fn(),
    expire: jest.fn(),
    set: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
  }
}));

jest.mock('./email.service', () => ({
  sendOTPEmail: jest.fn(),
}));

import { RateLimitError } from '@/lib/errors';

describe('AuthService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('generates a 6-digit OTP', () => {
    const otp = AuthService.generateOTP();
    expect(otp).toHaveLength(6);
    expect(Number(otp)).toBeGreaterThanOrEqual(100000);
    expect(Number(otp)).toBeLessThanOrEqual(999999);
  });

  it('hashes a value deterministically', () => {
    const value = 'test@example.com';
    const hash1 = AuthService.hashValue(value);
    const hash2 = AuthService.hashValue(value);
    expect(hash1).toBe(hash2);
  });

  describe('OTP Rate Limiter', () => {
    it('throws RateLimitError when limit exceeded', async () => {
      (redis.incr as jest.Mock).mockResolvedValue(4);
      await expect(AuthService.requestOTP('test@example.com', '127.0.0.1')).rejects.toThrow(RateLimitError);
    });

    it('processes OTP request when limit is not exceeded', async () => {
      (redis.incr as jest.Mock).mockResolvedValue(1);
      (redis.set as jest.Mock).mockResolvedValue('OK');
      await expect(AuthService.requestOTP('test@example.com', '127.0.0.1')).resolves.not.toThrow();
      expect(redis.set).toHaveBeenCalled();
    });
  });

  describe('verifyOTP', () => {
    it('throws OTP_EXPIRED when hash is not in redis', async () => {
      (redis.get as jest.Mock).mockResolvedValue(null);
      await expect(AuthService.verifyOTP('test@example.com', '123456')).rejects.toThrow('OTP_EXPIRED');
    });

    it('returns { valid: false } when hash does not match', async () => {
      (redis.get as jest.Mock).mockResolvedValue('wronghash');
      const result = await AuthService.verifyOTP('test@example.com', '123456');
      expect(result).toEqual({ valid: false });
    });

    it('returns { valid: true, registerToken } and sets register_token when hash matches', async () => {
      const code = '123456';
      const hash = AuthService.hashValue(code);
      (redis.get as jest.Mock).mockResolvedValue(hash);
      const result = await AuthService.verifyOTP('test@example.com', code);
      expect(result.valid).toBe(true);
      expect(result.registerToken).toBeDefined();
      expect(redis.set).toHaveBeenCalledWith(expect.stringContaining('register_token'), 'test@example.com', 'EX', 1800);
    });
  });
});
