import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAuth } from '@/lib/auth-guard';
import { ConflictError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from '@/services/payments/abacatepay.service';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';

/**
 * Creates a real AbacatePay PIX charge for one of the caller's own orders.
 * The order's `id` is sent as AbacatePay's `externalId`, so the payment-
 * confirmation webhook can map the charge straight back to it without any
 * extra persistence. Only callable while the order is still `AWAITING_PAYMENT`.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const order = await OrderService.getForUser(userId, id);
  if (order.status !== INITIAL_ORDER_STATUS) {
    throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
  }

  const amountInCents = Math.round(Number(order.total) * 100);
  const charge = await AbacatePayService.createPixCharge({
    amount: amountInCents,
    externalId: order.id,
    description: `Pedido ${order.id.slice(0, 8)} — Essência Cósmica`,
  });

  return NextResponse.json({ data: charge }, { status: 201 });
});
