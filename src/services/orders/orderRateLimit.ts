import {
  ORDER_QUOTES_PER_WINDOW,
  ORDER_RATE_WINDOW_SECONDS,
  ORDER_SUBMITS_PER_WINDOW,
  PIX_REQUESTS_PER_WINDOW,
} from '@/lib/constants/api-limits';
import { RateLimiter } from '@/lib/rateLimiter';

export type OrderRateLimitKind = 'submit' | 'quote' | 'pix';

/** Several buyers can share one carrier-grade NAT address, so the IP bound is a multiple of the buyer's. */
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

/**
 * Counts one request of `kind` against the signed-in buyer (user id) and the client IP, in separate Redis
 * scopes (`fix-api-abuse-limits`). Throws `RateLimitError` (429, pt-BR copy) over a limit; call it right
 * after authentication and before any work, so a refused request has no effect.
 */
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
