import { redis } from '@/lib/redis';
import crypto from 'crypto';
import { RateLimitError } from '@/lib/errors';

export interface RateLimitOptions {
  /**
   * Scope prefix to isolate keys (e.g. 'otp_request', 'login', 'verify_otp')
   */
  prefix: string;

  /**
   * Client IP address
   */
  ip?: string;

  /**
   * User identifier (e.g. email, user ID)
   */
  identifier?: string;

  /**
   * Max requests allowed per IP in the time window
   */
  ipLimit?: number;

  /**
   * Max requests allowed per identifier in the time window
   */
  identifierLimit?: number;

  /**
   * Time window in seconds (Redis TTL)
   * @default 900 (15 minutes)
   */
  windowSeconds?: number;

  /**
   * Custom error message if rate limit is exceeded
   */
  customMessage?: string;
}

export class RateLimiter {
  /**
   * Hashes sensitive identifiers like emails to prevent storing raw data in key names
   */
  private static hash(value: string): string {
    return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
  }

  /**
   * Formats a human-readable remaining time string (e.g. "15 minutos")
   */
  static formatDuration(seconds: number): string {
    if (seconds <= 60) {
      return `${seconds} segundo${seconds === 1 ? '' : 's'}`;
    }
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minuto${minutes === 1 ? '' : 's'}`;
  }

  /**
   * Checks both IP and Identifier limits against Redis.
   * Throws `RateLimitError` (HTTP 429) if either limit is exceeded.
   */
  static async check(options: RateLimitOptions): Promise<void> {
    const {
      prefix,
      ip,
      identifier,
      ipLimit,
      identifierLimit,
      windowSeconds = 900,
      customMessage
    } = options;

    // 1. Check IP Rate Limit if IP and ipLimit are provided
    if (ip && ipLimit && ipLimit > 0) {
      const ipKey = `rate_limit:${prefix}:ip:${ip.trim()}`;
      const ipAttempts = await redis.incr(ipKey);
      
      if (ipAttempts === 1) {
        await redis.expire(ipKey, windowSeconds);
      }

      if (ipAttempts > ipLimit) {
        const ttl = typeof redis.ttl === 'function' ? await redis.ttl(ipKey) : windowSeconds;
        const timeStr = this.formatDuration(ttl > 0 ? ttl : windowSeconds);
        throw new RateLimitError(
          customMessage || `Muitas requisições originadas do seu IP. Tente novamente em ${timeStr}.`
        );
      }
    }

    // 2. Check Identifier (Email / User) Rate Limit if identifier and identifierLimit are provided
    if (identifier && identifierLimit && identifierLimit > 0) {
      const hashedId = this.hash(identifier);
      const idKey = `rate_limit:${prefix}:id:${hashedId}`;
      const idAttempts = await redis.incr(idKey);

      if (idAttempts === 1) {
        await redis.expire(idKey, windowSeconds);
      }

      if (idAttempts > identifierLimit) {
        const ttl = typeof redis.ttl === 'function' ? await redis.ttl(idKey) : windowSeconds;
        const timeStr = this.formatDuration(ttl > 0 ? ttl : windowSeconds);
        throw new RateLimitError(
          customMessage || `Você atingiu o limite de tentativas para este e-mail. Tente novamente em ${timeStr}.`
        );
      }
    }
  }

  /**
   * Clears the identifier's counter after a successful operation (OTP verify,
   * login). The IP counter is never cleared: it runs out its window, so one
   * valid account of the caller's own can't refill an IP's budget for
   * guessing other accounts (`auth` "Abuse rate limiting").
   */
  static async reset(prefix: string, identifier: string): Promise<void> {
    await redis.del(`rate_limit:${prefix}:id:${this.hash(identifier)}`);
  }

  /**
   * Gets the remaining TTL in seconds for a specific key
   */
  static async getRemainingTtl(prefix: string, type: 'ip' | 'id', value: string): Promise<number> {
    const formatted = type === 'id' ? this.hash(value) : value.trim();
    const key = `rate_limit:${prefix}:${type}:${formatted}`;
    return await redis.ttl(key);
  }
}
