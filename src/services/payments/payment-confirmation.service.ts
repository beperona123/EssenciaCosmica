import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from './abacatepay.service';

/**
 * Pauses between `checkCharge` reads while the charge still reads unpaid: right
 * after a payment, AbacatePay's check can lag the webhook by a second or two
 * (seen in the sandbox; `abacatepay-live-check` polls for the same reason).
 * Four reads over about 3 s.
 */
const LOOKUP_RETRY_DELAYS_MS = [500, 1000, 1500];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Approves an order from AbacatePay's `transparent.completed` webhook only after
 * AbacatePay's own API reports the order's stored charge as paid
 * (`abacatepay-webhook-signature-verification` D5). The webhook is a notice, not
 * proof. Its secret is the only proof of origin, and the signature key is public,
 * so a leaked secret alone must not be able to approve an unpaid order.
 *
 * The charge looked up is always `order.pixChargeId`: the charge this server
 * created for the order's own total. A charge id, status or amount in the
 * payload is never trusted.
 *
 * Contract: `openspec/specs/customer-order-lifecycle/spec.md`.
 */
export class PaymentConfirmationService {
  static async confirmFromWebhook(
    orderId: string,
    { lookupRetryDelaysMs = LOOKUP_RETRY_DELAYS_MS }: { lookupRetryDelaysMs?: number[] } = {},
  ) {
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');

    // Already approved (a redelivery) or moved on: the same idempotent no-op as before, no lookup.
    if (order.status !== INITIAL_ORDER_STATUS) return { order, changed: false };

    if (!order.pixChargeId) {
      throw new ConflictError('Este pedido não tem uma cobrança PIX para confirmar.', 'ORDER_WITHOUT_PIX_CHARGE');
    }

    // An AbacatePay failure (ExternalServiceError) propagates: no change, and AbacatePay redelivers.
    let charge = await AbacatePayService.checkCharge(order.pixChargeId);
    for (const delay of lookupRetryDelaysMs) {
      if (charge.status === 'PAID') break;
      await wait(delay);
      charge = await AbacatePayService.checkCharge(order.pixChargeId);
    }

    if (charge.id !== order.pixChargeId || charge.status !== 'PAID') {
      throw new ConflictError('A AbacatePay não confirma o pagamento deste pedido.', 'PAYMENT_NOT_CONFIRMED');
    }

    return OrderService.confirmPayment(order.id);
  }
}
