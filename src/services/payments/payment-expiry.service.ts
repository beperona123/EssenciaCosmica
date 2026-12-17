import { AbacatePayService } from './abacatepay.service';
import { OrderService } from '@/services/orders/order.service';
import { FulfilmentOrchestrator } from '@/services/orders/fulfilmentOrchestrator';
import { PIX_EXPIRY_CANCELLATION_REASON } from '@/lib/constants/order-status';
import { isMockEnabled, isOfflineDemoEnabled } from '@/lib/env';
import { logError } from '@/lib/log';

export interface ReconcilableOrder {
  id: string;
  status: string;
  paymentExpiresAt: string | Date | null;
  pixChargeId: string | null;
}

const RECONCILE_CONCURRENCY = 5;

// Reconciliação preguiçosa disparada em leitura para pedidos AWAITING_PAYMENT com prazo Pix vencido (sem scheduler)
export class PaymentExpiryService {
  // Nunca lança erro: falhas do provedor são logadas e o pedido volta inalterado para retentar na próxima leitura
  static async reconcile<T extends ReconcilableOrder>(order: T): Promise<T> {
    if (order.status !== 'AWAITING_PAYMENT') return order;
    if (!order.pixChargeId) return order;

    const expired = Boolean(order.paymentExpiresAt && new Date(order.paymentExpiresAt) <= new Date());
    const offlineMockPix = isOfflineDemoEnabled() && isMockEnabled('MOCK_ABACATEPAY');
    if (!expired && !offlineMockPix) return order;

    try {
      const charge = await AbacatePayService.checkCharge(order.pixChargeId);
      if (charge.status === 'PAID') {
        const { order: confirmed, changed } = await OrderService.confirmPayment(order.id);
        if (changed) {
          await FulfilmentOrchestrator.onPaymentApproved(order.id);
        }
        return confirmed as T;
      }
      if (!expired) return order;
      const { order: cancelled } = await OrderService.cancelOrder(
        order.id,
        PIX_EXPIRY_CANCELLATION_REASON,
        { actor: 'system' }
      );
      return cancelled as T;
    } catch (err) {
      logError('PaymentExpiryService', `reconcile failed for order ${order.id}`, err);
      return order;
    }
  }

  /** `reconcile`, bounded-concurrency, for a page of orders. */
  static async reconcileMany<T extends ReconcilableOrder>(orders: readonly T[]): Promise<T[]> {
    const results: T[] = new Array(orders.length);
    let next = 0;

    async function worker() {
      while (true) {
        const i = next++;
        if (i >= orders.length) return;
        results[i] = await PaymentExpiryService.reconcile(orders[i]!);
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(RECONCILE_CONCURRENCY, orders.length) }, () => worker())
    );

    return results;
  }
}
