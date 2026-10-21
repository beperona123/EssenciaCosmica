import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { AuthorizationError, ConflictError, ExternalServiceError } from '@/lib/errors';
import { isSandboxTier } from '@/lib/env';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from '@/services/payments/abacatepay.service';

/**
 * Sandbox-only stand-in for the customer paying the PIX: asks AbacatePay's
 * dev-mode `/transparents/simulate-payment` to mark the order's own charge
 * paid. It deliberately does NOT confirm the order itself — exactly as in
 * production, confirmation comes only from AbacatePay's `transparent.completed`
 * webhook (`POST /api/webhooks/payment-confirmation`), or from the expiry
 * backstop on read (`PaymentExpiryService`). The PIX screen keeps polling the
 * order, same as it does for a real payment.
 *
 * Allowed in dev/test/staging (dev-mode AbacatePay keys), always refused in
 * production (`environment-tiers`).
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  if (!isSandboxTier()) {
    throw new AuthorizationError('Simulação de pagamento indisponível em produção.');
  }

  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const order = await OrderService.readOwnedOrder(userId, id);
  if (order.status !== INITIAL_ORDER_STATUS) {
    throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
  }
  // Always the order's own charge — a charge id sent by the client is never trusted.
  if (!order.pixChargeId) {
    throw new ConflictError('Este pedido ainda não tem uma cobrança PIX.', 'ORDER_WITHOUT_PIX_CHARGE');
  }

  const charge = await AbacatePayService.simulatePayment(order.pixChargeId);
  if (charge.status !== 'PAID') {
    throw new ExternalServiceError(`AbacatePay did not confirm the simulated payment (status ${charge.status})`, {
      userMessage: 'Não foi possível confirmar a simulação do pagamento. Tente novamente.',
    });
  }

  return NextResponse.json({ data: { id: order.id, status: order.status } }, { status: 202 });
});
