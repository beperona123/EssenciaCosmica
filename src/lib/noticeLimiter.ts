import crypto from 'crypto';
import { redis } from '@/lib/redis';

const NOTICE_WINDOW_SECONDS = 3600;

export type NoticeKind =
  | 'google_account_password_attempt'
  | 'password_account_google_attempt'
  | 'admin_account_storefront_attempt';

export class NoticeLimiter {
  private static key(kind: NoticeKind, email: string): string {
    const emailHash = crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    return `notice:${kind}:${emailHash}`;
  }

  // Libera a janela de 1h após falha de envio para erros transitórios do provedor não silenciarem tentativas futuras
  static async release(kind: NoticeKind, email: string): Promise<void> {
    await redis.del(this.key(kind, email));
  }

  // Usa SET NX para garantir no máximo um aviso por tipo e e-mail por hora mesmo sob concorrência
  static async shouldSend(kind: NoticeKind, email: string): Promise<boolean> {
    const result = await redis.set(this.key(kind, email), '1', 'EX', NOTICE_WINDOW_SECONDS, 'NX');
    return result === 'OK';
  }
}
