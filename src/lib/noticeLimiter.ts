import crypto from 'crypto';
import { redis } from '@/lib/redis';

const NOTICE_WINDOW_SECONDS = 3600;

export type NoticeKind =
  | 'google_account_password_attempt'
  | 'password_account_google_attempt'
  | 'admin_account_storefront_attempt';

/** At most one notice per kind per email per hour (`cross-provider-login-notices` D1). */
export class NoticeLimiter {
  /** True only for the caller whose `SET NX` created the hourly key: that caller sends. */
  static async shouldSend(kind: NoticeKind, email: string): Promise<boolean> {
    const emailHash = crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    const result = await redis.set(`notice:${kind}:${emailHash}`, '1', 'EX', NOTICE_WINDOW_SECONDS, 'NX');
    return result === 'OK';
  }
}
