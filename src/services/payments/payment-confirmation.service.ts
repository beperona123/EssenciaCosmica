import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { logError } from '@/lib/log';
import { sendAdminPaymentOnCancelledOrderEmail } from '@/services/notifications/order-notification.service';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from './abacatepay.service';

// Releituras espaçadas porque checkCharge na AbacatePay pode atrasar 1 a 2s em relação ao webhook
const LOOKUP_RETRY_DELAYS_MS = [500, 1000, 1500];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Aprova um pedido a partir do webhook `transparent.completed` somente após confirmar `order.pixChargeId`
 * como pago na própria API da AbacatePay.
 * Nunca confia em id, status ou valor vindos no corpo do webhook.
 */
export class PaymentConfirmationService {
  static async confirmFromWebhook(
    orderId: string,
    { lookupRetryDelaysMs = LOOKUP_RETRY_DELAYS_MS }: { lookupRetryDelaysMs?: number[] } = {},
  ) {
    const order = await db.orm.public.Order.where({ id: orderId }).first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');

    // Pedido já cancelado recebeu pagamento: abre alerta ao admin sem alterar o status do pedido
    if (order.status === 'CANCELLED') return this.flagPaymentOnCancelledOrder(order, lookupRetryDelaysMs);

    // Pedido já aprovado ou em etapa posterior: no-op idempotente sem consultar o provedor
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

  // Propaga ExternalServiceError sem alterar o pedido para que a AbacatePay reenvie o webhook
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
   * Abre no máximo uma task `PAYMENT_ON_CANCELLED_ORDER` por pedido usando advisory lock transacional,
   * mesmo com reentregas concorrentes ou após resolução anterior.
   * Responde 200 para encerrar retentativas do webhook e envia e-mail apenas na entrega que criou a task.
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
