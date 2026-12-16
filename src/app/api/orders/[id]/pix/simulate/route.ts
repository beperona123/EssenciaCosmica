import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAuth } from '@/lib/authGuard';
import { AuthorizationError, ConflictError, ExternalServiceError } from '@/lib/errors';
import { isSandboxTier } from '@/lib/env';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from '@/services/payments/abacatepay.service';

/**
 * Apenas sandbox (recusado em produção): aciona `simulate-payment` na AbacatePay para a cobrança do pedido.
 * Não aprova o pedido diretamente; a aprovação vem pelo webhook `payment-confirmation` ou pela reconciliação em leitura.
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
  // Usa sempre o pixChargeId gravado no pedido, nunca um id enviado pelo cliente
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
