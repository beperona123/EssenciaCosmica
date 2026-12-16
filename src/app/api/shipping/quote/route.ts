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

// Estimativa de frete sem login para o carrinho (sem persistência e com rate limit por IP); checkout autenticado usa POST /api/orders/quote
export const POST = apiHandler(async (req: NextRequest) => {
  await RateLimiter.check({
    prefix: 'shipping_quote',
    ip: getClientIp(req),
    ipLimit: 60,
    windowSeconds: 900,
  });

  const body = await req.json();
  // Valida limites antes de qualquer leitura de lote ou chamada à transportadora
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
