import { redis } from '@/lib/redis';
import crypto from 'crypto';
import { RateLimitError } from '@/lib/errors';

export interface RateLimitOptions {
  prefix: string;
  ip?: string;
  identifier?: string;
  ipLimit?: number;
  identifierLimit?: number;
  windowSeconds?: number;
  customMessage?: string;
}

export class RateLimiter {
  // Faz hash de identificadores sensíveis (como e-mail) para não gravar PII nas chaves do Redis
  private static hash(value: string): string {
    return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
  }

  static formatDuration(seconds: number): string {
    if (seconds <= 60) {
      return `${seconds} segundo${seconds === 1 ? '' : 's'}`;
    }
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minuto${minutes === 1 ? '' : 's'}`;
  }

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

  // Limpa apenas o contador do identificador e mantém o de IP para impedir abuso contra outras contas
  static async reset(prefix: string, identifier: string): Promise<void> {
    await redis.del(`rate_limit:${prefix}:id:${this.hash(identifier)}`);
  }

  static async getRemainingTtl(prefix: string, type: 'ip' | 'id', value: string): Promise<number> {
    const formatted = type === 'id' ? this.hash(value) : value.trim();
    const key = `rate_limit:${prefix}:${type}:${formatted}`;
    return await redis.ttl(key);
  }
}
