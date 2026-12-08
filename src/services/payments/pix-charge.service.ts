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

interface StoredChargeRow {
  pixChargeId: string | null;
  pixBrCode: string | null;
  pixBrCodeBase64: string | null;
  paymentExpiresAt: Date | string | null;
}

function toStoredChargeView(
  current: StoredChargeRow,
  amount: number,
  expiresInSeconds: number,
): PixChargeView {
  const expiresAt = current.paymentExpiresAt ? new Date(current.paymentExpiresAt) : null;
  if (!current.pixBrCode || !current.pixBrCodeBase64 || !expiresAt || expiresAt.getTime() <= Date.now()) {
    // The stored charge is past its deadline (or predates stored codes):
    // never issue a second charge for the same order.
    throw new ConflictError('O prazo para pagar este pedido terminou.', 'PIX_CHARGE_EXPIRED');
  }
  return toPixChargeView(
    {
      brCode: current.pixBrCode,
      brCodeBase64: current.pixBrCodeBase64,
      expiresAt: expiresAt.toISOString(),
      devMode: isSandboxTier(),
    },
    amount,
    expiresInSeconds,
  );
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockOrderRow(tx: DbTx, orderId: string): Promise<void> {
  const lock = db.raw.sql`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    .returnsRow({ id: 'pg/text@1' })
    .build();
  for await (const _row of tx.query(lock)) {
    // Row locked until the transaction ends.
  }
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
 * the QR code and the deadline never change.
 *
 * The gateway call runs outside any database transaction so a slow or hung
 * provider never holds a Postgres row lock or pool connection. Concurrent
 * first requests converge at the gateway via the order's stable outbound
 * `Idempotency-Key`, and step 3 re-reads under lock to keep whichever charge
 * was stored first.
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

    // Step 1: short transaction (no network) — validate status and return any stored charge.
    const step1 = await db.transaction(async (tx) => {
      await lockOrderRow(tx, orderId);

      const current = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!current || current.status !== INITIAL_ORDER_STATUS) {
        throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
      }

      if (current.pixChargeId) {
        return {
          kind: 'existing' as const,
          result: {
            created: false,
            charge: toStoredChargeView(current, amount, expiresInSeconds),
          },
        };
      }

      return {
        kind: 'create' as const,
        idempotencyKey: current.pixIdempotencyKey ?? undefined,
      };
    });

    if (step1.kind === 'existing') {
      return step1.result;
    }

    // Step 2: gateway call outside any DB transaction, using the order's stable Idempotency-Key.
    const charge = await AbacatePayService.createPixCharge({
      amount: Math.round(amount * 100),
      externalId: order.id,
      description: OrderService.buildPixDescription(order.orderItems),
      expiresIn: expiresInSeconds,
      idempotencyKey: step1.idempotencyKey,
    });

    // Step 3: short transaction — re-read under lock; keep an already-stored charge or persist ours.
    return db.transaction(async (tx) => {
      await lockOrderRow(tx, orderId);

      const current = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!current || current.status !== INITIAL_ORDER_STATUS) {
        throw new ConflictError('Este pedido não está mais aguardando pagamento.', 'ORDER_NOT_AWAITING_PAYMENT');
      }

      if (current.pixChargeId) {
        return {
          created: false,
          charge: toStoredChargeView(current, amount, expiresInSeconds),
        };
      }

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
