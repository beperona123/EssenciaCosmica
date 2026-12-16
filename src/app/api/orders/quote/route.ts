import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { ValidationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { OrderService } from '@/services/orders/order.service';
import { assertCheckoutInputBounds } from '@/services/orders/checkoutInputBounds';
import { enforceOrderRateLimit } from '@/services/orders/orderRateLimit';

const lineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

// Frete nunca entra neste schema (Zod descarta chaves extras) porque é sempre cotado no servidor
const quoteSchema = z.object({
  addressId: z.string().min(1),
  couponCodes: z.array(z.string()).default([]),
  lines: z.array(lineSchema).min(1),
  shippingServiceId: z.number().int().optional(),
});

// Cotação sem persistência idêntica ao cálculo de POST /api/orders; shippingServiceId omitido escolhe a primeira opção
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);
  await enforceOrderRateLimit('quote', userId, getClientIp(req));

  const body = await req.json();
  assertCheckoutInputBounds(body);
  const parsed = quoteSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const address = await OrderService.getOwnedAddress(userId, parsed.data.addressId);

  const result = await OrderService.priceCart({
    lines: parsed.data.lines,
    couponCodes: parsed.data.couponCodes,
    userId,
    toCep: address.cep,
    toState: address.state,
    shippingServiceId: parsed.data.shippingServiceId,
  });

  // Omite result.shippingQuote (resposta bruta interna da transportadora) na resposta ao cliente
  return NextResponse.json({ data: OrderService.toClientQuote(result) }, { status: 200 });
});
