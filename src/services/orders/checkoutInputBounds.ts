import { MAX_COUPON_CODE_LENGTH, MAX_COUPON_CODES, MAX_ORDER_LINES } from '@/lib/constants/api-limits';
import { InputLimitExceededError } from '@/lib/errors';

/**
 * Refuses an oversized checkout body with 422 and pt-BR copy (`fix-api-abuse-limits`), on the raw JSON,
 * before the schema runs and before any database or carrier call. Anything that is not the expected
 * shape is left to the route's Zod schema, which owns the validation messages.
 */
export function assertCheckoutInputBounds(body: unknown, options: { coupons?: boolean } = {}): void {
  if (typeof body !== 'object' || body === null) return;
  const { lines, couponCodes } = body as { lines?: unknown; couponCodes?: unknown };

  if (Array.isArray(lines) && lines.length > MAX_ORDER_LINES) {
    throw new InputLimitExceededError(
      `O pedido pode ter no máximo ${MAX_ORDER_LINES} itens diferentes. Remova alguns e tente novamente.`,
    );
  }

  if (options.coupons === false || !Array.isArray(couponCodes)) return;
  if (couponCodes.length > MAX_COUPON_CODES) {
    throw new InputLimitExceededError(`Você pode usar no máximo ${MAX_COUPON_CODES} cupons por pedido.`);
  }
  if (couponCodes.some((code) => typeof code === 'string' && code.length > MAX_COUPON_CODE_LENGTH)) {
    throw new InputLimitExceededError(`O código do cupom deve ter no máximo ${MAX_COUPON_CODE_LENGTH} caracteres.`);
  }
}
