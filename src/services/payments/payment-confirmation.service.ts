import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { logError } from '@/lib/log';
import { sendAdminPaymentOnCancelledOrderEmail } from '@/services/notifications/order-notification.service';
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

    // A cancelled order whose own charge was paid: the money arrived, so an admin is told
    // (`fix-one-pending-order-and-buyer-cancel` D4). Never a status change.
    if (order.status === 'CANCELLED') return this.flagPaymentOnCancelledOrder(order, lookupRetryDelaysMs);

    // Already approved (a redelivery) or moved on: the same idempotent no-op as before, no lookup.
    if (order.status !== INITIAL_ORDER_STATUS) return { order, changed: false };

    if (!order.pixChargeId) {
      throw new ConflictError('Este pedido não tem uma cobrança PIX para confirmar.', 'ORDER_WITHOUT_PIX_CHARGE');
    }

    const charge = await this.lookupPaidCharge(order.pixChargeId, lookupRetryDelaysMs);
    if (charge.id !== order.pixChargeId || charge.status !== 'PAID') {
      throw new ConflictError('A AbacatePay não confirma o pagamento deste pedido.', 'PAYMENT_NOT_CONFIRMED');
    }

    return OrderService.confirmPayment(order.id);
  }

  /**
   * Reads the charge, re-reading while it still reads unpaid (see `LOOKUP_RETRY_DELAYS_MS`).
   * An AbacatePay failure (ExternalServiceError) propagates: no change, and AbacatePay redelivers.
   */
  private static async lookupPaidCharge(chargeId: string, delays: number[]) {
    let charge = await AbacatePayService.checkCharge(chargeId);
    for (const delay of delays) {
      if (charge.status === 'PAID') break;
      await wait(delay);
      charge = await AbacatePayService.checkCharge(chargeId);
    }
    return charge;
  }

  /**
   * Opens one `PAYMENT_ON_CANCELLED_ORDER` task per order, however many times AbacatePay
   * redelivers and even after the task was resolved: the existence check and the insert run
   * under one transaction-scoped advisory lock keyed by the order, so concurrent deliveries
   * cannot both insert. The store is e-mailed once, by the delivery that created the task.
   * Answers like any other ignored webhook (200) so AbacatePay stops retrying.
   */
  private static async flagPaymentOnCancelledOrder(
    order: { id: string; pixChargeId: string | null },
    delays: number[],
  ) {
    if (!order.pixChargeId) return { order, changed: false };

    const charge = await this.lookupPaidCharge(order.pixChargeId, delays);
    if (charge.id !== order.pixChargeId || charge.status !== 'PAID') return { order, changed: false };

    const created = await db.transaction(async (tx) => {
      await tx.execute(
        db.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`payment-on-cancelled:${order.id}`}))`.affectedCount().build(),
      );
      const existing = await tx.orm.public.AdminTask
        .where({ orderId: order.id, type: 'PAYMENT_ON_CANCELLED_ORDER' })
        .first();
      if (existing) return false;
      await tx.orm.public.AdminTask.create({
        id: crypto.randomUUID(),
        type: 'PAYMENT_ON_CANCELLED_ORDER',
        status: 'OPEN',
        orderId: order.id,
        title: 'Pagamento recebido em pedido cancelado',
        detail:
          'O Pix deste pedido foi pago depois que o pedido foi cancelado. O estoque pode já ter sido vendido: reembolse o cliente ou recrie o pedido.',
        updatedAt: new Date(),
      });
      return true;
    });

    if (created) {
      sendAdminPaymentOnCancelledOrderEmail(order.id).catch((err) => {
        logError('payment-confirmation', `store e-mail for paid cancelled order ${order.id} failed`, err);
      });
    }
    return { order, changed: false };
  }
}
