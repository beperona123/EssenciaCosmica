import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { ValidationError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { CART_TOKEN_COOKIE } from '@/lib/constants/cart-reservation';

const lineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
});

// `shipping` is intentionally not part of this schema — a client-supplied
// value is always ignored (Zod strips unknown keys); the figure is a locked,
// server-computed carrier quote (see `checkout-shipping-quote`). `cpf` is
// validated (format + check digits) only when the buyer has none on file.
const createOrderSchema = z.object({
  addressId: z.string().min(1),
  couponCodes: z.array(z.string()).default([]),
  lines: z.array(lineSchema).min(1),
  shippingServiceId: z.number().int(),
  cpf: z.string().optional(),
});

/**
 * The authenticated buyer's own orders, newest first, paginated (`page` /
 * `limit`, default 20, max 100), each with its items and applied-promotion
 * breakdown.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20));

  const result = await OrderService.listForUser(userId, { page, limit });
  return NextResponse.json(
    { data: result.data, total: result.total, page: result.page, limit: result.limit },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
});

/**
 * Places an order: recomputes the cart server-side and persists it in one
 * transaction (see `OrderService.createOrder`). `ConflictError` (insufficient
 * stock or a usage limit reached) and `ValidationError` surface through
 * `apiHandler` at their own status codes.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);

  const body = await req.json();
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const address = await OrderService.getOwnedAddress(userId, parsed.data.addressId);

  const order = await OrderService.createOrder(
    userId,
    {
      lines: parsed.data.lines,
      couponCodes: parsed.data.couponCodes,
      address,
      shippingServiceId: parsed.data.shippingServiceId,
      cpf: parsed.data.cpf,
    },
    req.cookies.get(CART_TOKEN_COOKIE)?.value,
  );

  return NextResponse.json({ data: order }, { status: 201 });
});
