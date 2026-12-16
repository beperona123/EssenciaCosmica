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

// Mensagens em pt-BR em todos os campos porque o primeiro erro chega ao comprador em toast
const lineSchema = z.object({
  productId: z.string({ error: 'Produto inválido.' }).min(1, { error: 'Produto inválido.' }),
  quantity: z
    .number({ error: 'Quantidade inválida.' })
    .int({ error: 'Quantidade inválida.' })
    .positive({ error: 'Quantidade inválida.' }),
});

// Frete fica fora do schema (cotado no servidor); cpf só é validado quando o comprador ainda não tem CPF salvo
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
  // Total confirmado pelo comprador; divergência retorna 409 PRICE_CHANGED com a cotação atualizada
  expectedTotal: z
    .number({ error: 'Confira o total do pedido antes de pagar.' })
    .nonnegative({ error: 'Confira o total do pedido antes de pagar.' }),
  cpf: z.string({ error: 'CPF inválido.' }).optional(),
});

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

export const POST = apiHandler(async (req: NextRequest) => {
  const { userId } = await requireAuth(req);
  await enforceOrderRateLimit('submit', userId, getClientIp(req));

  const body = await req.json();
  assertCheckoutInputBounds(body);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  // Exclui cpf do fingerprint para não derivar hash de idempotência a partir de PII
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
