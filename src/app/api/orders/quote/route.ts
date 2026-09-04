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

const quoteSchema = z.object({
  addressId: z.string().min(1),
  couponCodes: z.array(z.string()).default([]),
  lines: z.array(lineSchema).min(1),
  shipping: z.number().min(0),
});

/**
 * No-persist price quote: the exact computation `POST /api/orders` will run
 * before writing, so the checkout page always renders what will be stored.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);

  const body = await req.json();
  const parsed = quoteSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  await OrderService.assertAddressOwnership(userId, parsed.data.addressId);

  const result = await OrderService.priceCart({
    lines: parsed.data.lines,
    couponCodes: parsed.data.couponCodes,
    userId,
    shipping: parsed.data.shipping,
  });

  return NextResponse.json({ data: result }, { status: 200 });
});
