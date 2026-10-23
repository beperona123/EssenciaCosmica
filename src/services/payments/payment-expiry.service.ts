import { AbacatePayService } from './abacatepay.service';
import { OrderService } from '@/services/orders/order.service';
import { PIX_EXPIRY_CANCELLATION_REASON } from '@/lib/constants/order-status';
import { logError } from '@/lib/log';

/** Loosest shape `reconcile` needs off an order row — real rows carry more. */
export interface ReconcilableOrder {
  id: string;
  status: string;
  paymentExpiresAt: string | Date | null;
  pixChargeId: string | null;
}

const RECONCILE_CONCURRENCY = 5;

/**
 * Lazy, read-triggered resolution of an `AWAITING_PAYMENT` order whose PIX
 * deadline has passed — no scheduler involved. Called best-effort from every
 * authoritative order-read path.
 *
 * Contract: `openspec/specs/pix-payment-expiry/spec.md`.
 */
export class PaymentExpiryService {
  /**
   * Resolves a single order if (and only if) it is expired and unpaid.
   * Never throws — a provider error is logged and the order is returned
   * unchanged, to be retried on the next read.
   */
  static async reconcile<T extends ReconcilableOrder>(order: T): Promise<T> {
    if (order.status !== 'AWAITING_PAYMENT') return order;
    if (!order.paymentExpiresAt) return order;
    if (new Date(order.paymentExpiresAt) > new Date()) return order;
    if (!order.pixChargeId) return order;

    try {
      const charge = await AbacatePayService.checkCharge(order.pixChargeId);
      if (charge.status === 'PAID') {
        const { order: confirmed } = await OrderService.confirmPayment(order.id);
        return confirmed as T;
      }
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
