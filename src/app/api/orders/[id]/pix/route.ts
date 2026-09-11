import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAuth } from '@/lib/auth-guard';
import { ConflictError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from '@/services/payments/abacatepay.service';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { db } from '@/prisma/db';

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

  // Overridable TTL for the generated charge — unset in production (AbacatePay
  // applies its own default); set short in `.env.test`'s e2e run so
  // `pix-payment-expiry`'s auto-cancel path can be exercised quickly.
  const rawExpiresIn = process.env.PIX_EXPIRES_IN_SECONDS;
  const parsedExpiresIn = rawExpiresIn ? Number.parseInt(rawExpiresIn, 10) : NaN;
  const expiresIn = Number.isInteger(parsedExpiresIn) && parsedExpiresIn > 0 ? parsedExpiresIn : undefined;

  const amountInCents = Math.round(Number(order.total) * 100);
  const charge = await AbacatePayService.createPixCharge({
    amount: amountInCents,
    externalId: order.id,
    description: `Pedido ${order.id.slice(0, 8)} — Essência Cósmica`,
    expiresIn,
  });

  // Persist the deadline so PaymentExpiryService can later resolve the order
  // without a scheduler — re-issuing a charge overwrites both fields.
  await db.orm.public.Order.where({ id: order.id }).update({
    pixChargeId: charge.id,
    paymentExpiresAt: charge.expiresAt,
  });

  return NextResponse.json({ data: charge }, { status: 201 });
});
