import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAuth } from '@/lib/auth-guard';
import { AuthorizationError, ConflictError, ValidationError } from '@/lib/errors';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from '@/services/payments/abacatepay.service';

const bodySchema = z.object({ chargeId: z.string().min(1) });

/**
 * Dev-only helper: tells AbacatePay to mark a charge paid (their sandbox-only
 * `/transparents/simulate-payment` endpoint — a no-op against a production
 * key) and immediately confirms the order ourselves, so local/CI testing
 * doesn't depend on a live public webhook tunnel. `POST
 * /api/webhooks/payment-confirmation` is still the path of record once a real
 * tunnel/domain is registered with AbacatePay.
 */
export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  if (process.env.NODE_ENV === 'production') {
    throw new AuthorizationError('Simulação de pagamento indisponível em produção.');
  }

  const { userId } = await requireAuth(req);
  const { id } = await context!.params;

  const order = await OrderService.getForUser(userId, id);
  if (order.status !== INITIAL_ORDER_STATUS) {
    throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
  }

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  await AbacatePayService.simulatePayment(parsed.data.chargeId);
  const { order: confirmed } = await OrderService.confirmPayment(order.id);

  return NextResponse.json({ data: confirmed }, { status: 200 });
});
