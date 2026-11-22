import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { ValidationError } from '@/lib/errors';
import { RateLimiter } from '@/lib/rateLimiter';
import { cepToState } from '@/lib/cepToState';
import { resolveSellableBatch, selectSellablePrice } from '@/services/orders/resolveBatch';
import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { getClientIp } from '@/lib/getClientIp';
import { assertCheckoutInputBounds } from '@/services/orders/checkoutInputBounds';

const lineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

const shippingQuoteSchema = z.object({
  cep: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  lines: z.array(lineSchema).min(1),
});

/**
 * Pre-auth freight estimate for the cart page: no session required, nothing
 * persisted. Round 2 (session-authenticated checkout) uses
 * `POST /api/orders/quote` instead, which prices against the buyer's own
 * address and applied coupons. Rate-limited per IP since it needs no login.
 *
 * Contract: `checkout-shipping-quote`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  await RateLimiter.check({
    prefix: 'shipping_quote',
    ip: getClientIp(req),
    ipLimit: 60,
    windowSeconds: 900,
  });

  const body = await req.json();
  // Before any batch read or carrier call; this route takes no coupons.
  assertCheckoutInputBounds(body, { coupons: false });
  const parsed = shippingQuoteSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const toState = cepToState(parsed.data.cep);
  if (!toState) throw new ValidationError('CEP inválido.');

  let declaredValue = 0;
  for (const line of parsed.data.lines) {
    const batch = await resolveSellableBatch(line.productId);
    declaredValue += selectSellablePrice(batch) * line.quantity;
  }

  const result = await ShippingQuoteService.quoteForCart({
    toCep: parsed.data.cep.replace(/\D/g, ''),
    toState,
    lines: parsed.data.lines,
    declaredValue: Math.round((declaredValue + Number.EPSILON) * 100) / 100,
  });

  return NextResponse.json(
    { data: { options: result.options, estimated: result.estimated } },
    { status: 200 },
  );
});
