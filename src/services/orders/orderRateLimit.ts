import {
  ORDER_QUOTES_PER_WINDOW,
  ORDER_RATE_WINDOW_SECONDS,
  ORDER_SUBMITS_PER_WINDOW,
  PIX_REQUESTS_PER_WINDOW,
} from '@/lib/constants/api-limits';
import { RateLimiter } from '@/lib/rateLimiter';

export type OrderRateLimitKind = 'submit' | 'quote' | 'pix';

// Múltiplo por IP para acomodar vários compradores atrás do mesmo CGNAT
const IP_LIMIT_FACTOR = 5;

const KINDS: Record<OrderRateLimitKind, { prefix: string; limit: number; message: string }> = {
  submit: {
    prefix: 'order_submit',
    limit: ORDER_SUBMITS_PER_WINDOW,
    message: 'Muitas tentativas de finalizar o pedido. Aguarde alguns minutos e tente novamente.',
  },
  quote: {
    prefix: 'order_quote',
    limit: ORDER_QUOTES_PER_WINDOW,
    message: 'Muitas consultas de valores em pouco tempo. Aguarde alguns minutos e tente novamente.',
  },
  pix: {
    prefix: 'order_pix',
    limit: PIX_REQUESTS_PER_WINDOW,
    message: 'Muitas consultas do Pix em pouco tempo. Aguarde alguns minutos e tente novamente.',
  },
};

// Aplica rate limit separado por usuário e por IP no Redis; chamar logo após autenticação antes de qualquer trabalho
export async function enforceOrderRateLimit(kind: OrderRateLimitKind, userId: string, ip: string): Promise<void> {
  const { prefix, limit, message } = KINDS[kind];
  await RateLimiter.check({
    prefix,
    identifier: userId,
    identifierLimit: limit,
    ip,
    ipLimit: limit * IP_LIMIT_FACTOR,
    windowSeconds: ORDER_RATE_WINDOW_SECONDS,
    customMessage: message,
  });
}
