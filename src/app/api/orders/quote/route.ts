import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAuth } from '@/lib/auth-guard';
import { ValidationError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';

const lineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

// `shipping` is intentionally not part of this schema — a client-supplied
// value is always ignored (Zod strips unknown keys); the figure is a
// server-computed carrier quote (see `checkout-shipping-quote`).
const quoteSchema = z.object({
  addressId: z.string().min(1),
  couponCodes: z.array(z.string()).default([]),
  lines: z.array(lineSchema).min(1),
  shippingServiceId: z.number().int().optional(),
});

/**
 * No-persist price quote: the exact computation `POST /api/orders` will run
 * before writing, so the checkout page always renders what will be stored.
 * `shippingServiceId` is which quoted carrier service the buyer picked;
 * omitted picks the first quoted option (the initial, pre-selection quote).
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`, `checkout-shipping-quote`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);

  const body = await req.json();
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

  // `result.shippingQuote` carries the raw carrier response for
  // `createOrder` to lock — internal only, so it's left out below rather
  // than sent to the client.
  return NextResponse.json({
    data: {
      lines: result.lines,
      subtotal: result.subtotal,
      shipping: result.shipping,
      shippingServiceId: result.shippingServiceId,
      shippingOptions: result.shippingOptions,
      shippingEstimated: result.shippingEstimated,
      applied: result.applied,
      discount: result.discount,
      total: result.total,
    },
  }, { status: 200 });
});
