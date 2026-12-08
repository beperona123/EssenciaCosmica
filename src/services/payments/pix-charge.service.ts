import { db } from '@/prisma/db';
import { ConflictError } from '@/lib/errors';
import { isSandboxTier, pixExpiresInSeconds } from '@/lib/env';
import { INITIAL_ORDER_STATUS } from '@/lib/constants/order-status';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from './abacatepay.service';

/** The charge as the payment screen needs it: the amount and the charge's full lifetime too. */
export interface PixChargeView {
  readonly brCode: string;
  readonly brCodeBase64: string;
  readonly expiresAt: string;
  /** Lifetime the charge was issued with, so a reopened screen can size its bar correctly. */
  readonly expiresInSeconds: number;
  /** Order total in BRL. */
  readonly amount: number;
  readonly devMode: boolean;
}

function toPixChargeView(
  charge: { brCode: string; brCodeBase64: string; expiresAt: string; devMode: boolean },
  amount: number,
  expiresInSeconds: number,
): PixChargeView {
  return {
    brCode: charge.brCode,
    brCodeBase64: charge.brCodeBase64,
    expiresAt: charge.expiresAt,
    expiresInSeconds,
    amount,
    devMode: charge.devMode,
  };
}

export interface PixChargeResult {
  charge: PixChargeView;
  /** `true` when this call created the charge; `false` when it returned the stored one. */
  created: boolean;
}

/**
 * One Pix charge per order, reused until it expires
 * (`pix-payment-expiry` "One PIX charge per order, reused until it expires").
 *
 * The first request for an order creates the charge and stores its id,
 * deadline and payment code on the order. Every later request, including a
 * buyer reopening payment from `/perfil/pedidos/[id]`, gets that same charge back, so
 * the QR code and the deadline never change. The order row is locked while
 * the charge is created, so concurrent first requests produce a single
 * provider charge.
 */
export class PixChargeService {
  static async getOrCreate(userId: string, orderId: string): Promise<PixChargeResult> {
    // Authoritative read: runs the expiry reconciliation, so an order whose
    // deadline has passed is cancelled (or confirmed) before we look at it.
    const order = await OrderService.readOwnedOrder(userId, orderId);
    if (order.status !== INITIAL_ORDER_STATUS) {
      throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
    }

    const amount = Number(order.total);
    const expiresInSeconds = pixExpiresInSeconds();

    return db.transaction(async (tx) => {
      const lock = db.raw.sql`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      for await (const _row of tx.query(lock)) {
        // Row locked until the transaction ends.
      }

      const current = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!current || current.status !== INITIAL_ORDER_STATUS) {
        throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
      }

      if (current.pixChargeId) {
        const expiresAt = current.paymentExpiresAt ? new Date(current.paymentExpiresAt) : null;
        if (!current.pixBrCode || !current.pixBrCodeBase64 || !expiresAt || expiresAt.getTime() <= Date.now()) {
          // The stored charge is past its deadline (or predates stored codes):
          // never issue a second charge for the same order.
          throw new ConflictError('O prazo para pagar este pedido terminou.', 'PIX_CHARGE_EXPIRED');
        }
        return {
          created: false,
          charge: toPixChargeView(
            {
              brCode: current.pixBrCode,
              brCodeBase64: current.pixBrCodeBase64,
              expiresAt: expiresAt.toISOString(),
              devMode: isSandboxTier(),
            },
            amount,
            expiresInSeconds,
          ),
        };
      }

      const charge = await AbacatePayService.createPixCharge({
        amount: Math.round(amount * 100),
        externalId: order.id,
        description: OrderService.buildPixDescription(order.orderItems),
        expiresIn: expiresInSeconds,
        idempotencyKey: current.pixIdempotencyKey ?? undefined,
      });

      // Persist the deadline so PaymentExpiryService can resolve the order
      // without a scheduler, and the code so reopening shows the same QR.
      await tx.orm.public.Order.where({ id: orderId }).update({
        pixChargeId: charge.id,
        pixBrCode: charge.brCode,
        pixBrCodeBase64: charge.brCodeBase64,
        paymentExpiresAt: charge.expiresAt,
      });

      return { created: true, charge: toPixChargeView(charge, amount, expiresInSeconds) };
    });
  }
}
