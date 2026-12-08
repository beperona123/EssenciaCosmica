import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { ValidationError } from '@/lib/errors';
import { getClientIp } from '@/lib/getClientIp';
import { withIdempotency } from '@/lib/idempotency';
import { OrderService } from '@/services/orders/order.service';
import { assertCheckoutInputBounds } from '@/services/orders/checkoutInputBounds';
import { enforceOrderRateLimit } from '@/services/orders/orderRateLimit';
import { CART_TOKEN_COOKIE } from '@/lib/constants/cart-reservation';

// pt-BR copy on every field: the first issue's message reaches the buyer as a
// toast, so no Zod default ("Invalid input: expected number...") may leak.
const lineSchema = z.object({
  productId: z.string({ error: 'Produto inválido.' }).min(1, { error: 'Produto inválido.' }),
  quantity: z
    .number({ error: 'Quantidade inválida.' })
    .int({ error: 'Quantidade inválida.' })
    .positive({ error: 'Quantidade inválida.' }),
});

// `shipping` is intentionally not part of this schema — a client-supplied
// value is always ignored (Zod strips unknown keys); the figure is a locked,
// server-computed carrier quote (see `checkout-shipping-quote`). `cpf` is
// validated (format + check digits) only when the buyer has none on file.
const createOrderSchema = z.object({
  addressId: z
    .string({ error: 'Selecione um endereço de entrega.' })
    .min(1, { error: 'Selecione um endereço de entrega.' }),
  couponCodes: z.array(z.string({ error: 'Cupom inválido.' }), { error: 'Cupom inválido.' }).default([]),
  lines: z
    .array(lineSchema, { error: 'Seu carrinho está vazio.' })
    .min(1, { error: 'Seu carrinho está vazio.' }),
  shippingServiceId: z
    .number({ error: 'Escolha uma opção de frete antes de pagar.' })
    .int({ error: 'Escolha uma opção de frete antes de pagar.' }),
  // The total the buyer saw and confirmed; the server refuses a mismatch (409 PRICE_CHANGED).
  expectedTotal: z
    .number({ error: 'Confira o total do pedido antes de pagar.' })
    .nonnegative({ error: 'Confira o total do pedido antes de pagar.' }),
  cpf: z.string({ error: 'CPF inválido.' }).optional(),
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
 * stock or a usage limit reached), `PriceChangedError` (the confirmed total is stale: 409 `PRICE_CHANGED` with the refreshed quote) and `ValidationError` surface through
 * `apiHandler` at their own status codes.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`.
 */
export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);
  await enforceOrderRateLimit('submit', userId, getClientIp(req));

  const body = await req.json();
  assertCheckoutInputBounds(body);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  // Exclude `cpf` from the request hash (`request-idempotency`: no hash derived from PII).
  const fingerprint = {
    addressId: parsed.data.addressId,
    couponCodes: parsed.data.couponCodes,
    lines: parsed.data.lines,
    shippingServiceId: parsed.data.shippingServiceId,
    expectedTotal: parsed.data.expectedTotal,
  };

  return withIdempotency(req, userId, 'POST /api/orders', fingerprint, async () => {
    const address = await OrderService.getOwnedAddress(userId, parsed.data.addressId);

    const order = await OrderService.createOrder(
      userId,
      {
        lines: parsed.data.lines,
        couponCodes: parsed.data.couponCodes,
        address,
        shippingServiceId: parsed.data.shippingServiceId,
        expectedTotal: parsed.data.expectedTotal,
        cpf: parsed.data.cpf,
      },
      req.cookies.get(CART_TOKEN_COOKIE)?.value,
    );

    return NextResponse.json({ data: order }, { status: 201 });
  });
});
