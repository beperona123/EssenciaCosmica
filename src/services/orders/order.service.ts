import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { INITIAL_ORDER_STATUS, OrderStatus } from '@/lib/constants/order-status';
import type { DiscountType, PromotionTargetType } from '@/lib/constants/promotion';
import { PromotionService } from '@/services/promotions/promotion.service';
import { toOrderPromotionInputs } from '@/services/promotions/mapping';
import { resolveSellableBatch } from './resolve-batch';
import { ReservationService } from '@/services/cart/reservation.service';
import { assertCanTransition, Actor } from './order-status-machine';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';
import type { CreatedOrder, PriceCartInput, PriceCartResult, PricedLine } from './types';

/**
 * Oldest-first, fully-typed view of an order's `OrderPromotion` snapshot.
 * `rows` comes straight off `.include('promotions')`, whose loosened
 * generated type carries an index signature rather than named fields.
 */
function mapOrderPromotions(rows: readonly Record<string, unknown>[]) {
  return [...rows]
    .sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime())
    .map((p) => ({
      id: p.id as string,
      promotionId: (p.promotionId as string | null) ?? null,
      code: (p.code as string | null) ?? null,
      name: p.name as string,
      discountType: p.discountType as DiscountType,
      value: Number(p.value),
      targetType: p.targetType as PromotionTargetType,
      appliedAmount: Number(p.appliedAmount),
    }));
}

/** Round a monetary value to two decimal places. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Order items with their catalog name/category flattened on — from
 * `.include('orderItems', (items) => items.include('product'))`. Image/media
 * enrichment is out of scope (`storefront-live-data` owns full catalog data).
 */
function mapOrderItems(items: readonly Record<string, unknown>[]) {
  return items.map((item) => {
    const product = item.product as Record<string, unknown> | null | undefined;
    return {
      id: item.id as string,
      productId: item.productId as string,
      quantity: item.quantity as number,
      price: Number(item.price),
      batchId: (item.batchId as string | null | undefined) ?? null,
      productName: (product?.name as string | undefined) ?? null,
      productCategory: (product?.category as string | undefined) ?? null,
    };
  });
}

const SERIALIZATION_FAILURE_SQLSTATE = '40001';

/** Detects a Postgres serialization-failure error surfaced through the ORM. */
function isSerializationFailure(err: unknown): boolean {
  const asRecord = err as { sqlState?: unknown; cause?: { code?: unknown } } | null | undefined;
  const sqlState = asRecord?.sqlState ?? asRecord?.cause?.code;
  return sqlState === SERIALIZATION_FAILURE_SQLSTATE;
}

export class OrderService {
  /**
   * Price a cart server-side: resolve each line's sellable batch, take
   * `preSalePrice ?? regularPrice`, sum the subtotal, and delegate the
   * discount to `PromotionService.evaluate`. Pure with respect to its
   * inputs and the database state at call time — no writes.
   *
   * `POST /api/orders/quote` returns this directly; `POST /api/orders` calls
   * it, then persists (see `OrderService.createOrder`), guaranteeing the quote
   * and the placed order agree.
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async priceCart(input: PriceCartInput): Promise<PriceCartResult> {
    if (input.lines.length === 0) {
      throw new ValidationError('O carrinho está vazio.');
    }

    const lines: PricedLine[] = [];
    for (const line of input.lines) {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw new ValidationError('Quantidade inválida.');
      }
      const batch = await resolveSellableBatch(line.productId);
      const unitPrice = batch.preSalePrice ?? batch.regularPrice;
      lines.push({
        productId: line.productId,
        batchId: batch.id,
        quantity: line.quantity,
        unitPrice,
      });
    }

    const subtotal = round2(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));

    const evalResult = await PromotionService.evaluate({
      lines: lines.map((l) => ({
        productId: l.productId,
        unitPrice: l.unitPrice,
        quantity: l.quantity,
      })),
      userId: input.userId,
      enteredCodes: input.couponCodes,
    });

    const shipping = round2(input.shipping);
    const total = round2(subtotal + shipping - evalResult.totalDiscount);

    return {
      lines,
      subtotal,
      shipping,
      applied: evalResult.applied,
      discount: evalResult.totalDiscount,
      total,
    };
  }

  /** Throws `NotFoundError` unless `addressId` belongs to `userId`. */
  static async assertAddressOwnership(userId: string, addressId: string): Promise<void> {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();
    if (!address) throw new NotFoundError('Endereço não encontrado.');
  }

  /**
   * Prices the cart, then persists it in one `SERIALIZABLE` transaction:
   * `Order` (`AWAITING_PAYMENT`), `OrderItem[]`, one `OrderPromotion` per
   * applied promotion, a `PromotionRedemption` per applied promotion that
   * carries a usage limit, the initial `OrderStatusHistory` row, and
   * `Batch.availableQuantity` decrements. Stock and usage limits are
   * re-checked under `SELECT ... FOR UPDATE` locks inside the transaction —
   * `priceCart`'s result is advisory only. Retries once on a serialization
   * failure before surfacing it.
   *
   * When `cartToken` is given, that cart's stock holds are released once the
   * order commits (see `cart-stock-reservation`): the units are now decremented
   * from `Batch.availableQuantity`, so a lingering hold would double-count
   * against availability. A hold is never a substitute for the stock check
   * above — an insufficient true `availableQuantity` still fails the order.
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async createOrder(
    userId: string,
    input: Omit<PriceCartInput, 'userId'>,
    cartToken?: string,
  ): Promise<CreatedOrder> {
    const pricing = await this.priceCart({ ...input, userId });

    const attempt = (): Promise<CreatedOrder> => db.transaction(async (tx) => {
      await tx.execute(
        db.raw.sql`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`.affectedCount().build(),
      );

      // Stock: lock, re-read, and decrement every referenced batch. Read-your-
      // own-writes within the transaction makes this correct even if two
      // lines resolve to the same batch.
      for (const line of pricing.lines) {
        const plan = db.raw.sql`SELECT "availableQuantity" FROM "Batch" WHERE id = ${line.batchId} FOR UPDATE`
          .returnsRow({ availableQuantity: 'pg/int4@1' })
          .build();
        let current: number | null = null;
        for await (const row of tx.query(plan)) current = row.availableQuantity;

        if (current === null || current < line.quantity) {
          throw new ConflictError('Estoque insuficiente para um ou mais itens do carrinho.', 'OUT_OF_STOCK');
        }
        await tx.orm.public.Batch.where({ id: line.batchId }).update({
          availableQuantity: current - line.quantity,
        });
      }

      // Usage limits: lock the Promotion row and re-count redemptions for
      // every applied promotion that carries a global or per-user limit.
      const limitedPromotionIds = new Set<string>();
      for (const applied of pricing.applied) {
        if (!applied.promotionId) continue;

        const plan = db.raw.sql`SELECT "usageLimit", "usageLimitPerUser" FROM "Promotion" WHERE id = ${applied.promotionId} FOR UPDATE`
          .returnsRow({ usageLimit: 'pg/int4@1', usageLimitPerUser: 'pg/int4@1' })
          .build();
        let limits: { usageLimit: number | null; usageLimitPerUser: number | null } | null = null;
        for await (const row of tx.query(plan)) limits = row;
        if (!limits || (limits.usageLimit === null && limits.usageLimitPerUser === null)) continue;

        limitedPromotionIds.add(applied.promotionId);

        if (limits.usageLimit !== null) {
          const globalCount = (
            await tx.orm.public.PromotionRedemption.where({ promotionId: applied.promotionId }).all()
          ).length;
          if (globalCount >= limits.usageLimit) {
            throw new ConflictError('Uma das promoções aplicadas atingiu o limite de uso.', 'PROMOTION_LIMIT_REACHED');
          }
        }
        if (limits.usageLimitPerUser !== null) {
          const userCount = (
            await tx.orm.public.PromotionRedemption
              .where({ promotionId: applied.promotionId, userId })
              .all()
          ).length;
          if (userCount >= limits.usageLimitPerUser) {
            throw new ConflictError('Uma das promoções aplicadas atingiu o limite de uso.', 'PROMOTION_LIMIT_REACHED');
          }
        }
      }

      const orderId = crypto.randomUUID();
      await tx.orm.public.Order.create({
        id: orderId,
        userId,
        status: INITIAL_ORDER_STATUS,
        subtotal: pricing.subtotal.toFixed(2),
        shipping: pricing.shipping.toFixed(2),
        discount: pricing.discount.toFixed(2),
        total: pricing.total.toFixed(2),
        updatedAt: new Date(),
      });

      for (const line of pricing.lines) {
        await tx.orm.public.OrderItem.create({
          id: crypto.randomUUID(),
          orderId,
          productId: line.productId,
          batchId: line.batchId,
          quantity: line.quantity,
          price: line.unitPrice.toFixed(2),
        });
      }

      const orderPromotionInputs = toOrderPromotionInputs(orderId, {
        applied: pricing.applied,
        totalDiscount: pricing.discount,
      });
      for (const opInput of orderPromotionInputs) {
        await tx.orm.public.OrderPromotion.create({
          id: crypto.randomUUID(),
          orderId: opInput.orderId,
          promotionId: opInput.promotionId,
          code: opInput.code,
          name: opInput.name,
          discountType: opInput.discountType,
          value: opInput.value.toFixed(2),
          targetType: opInput.targetType,
          appliedAmount: opInput.appliedAmount.toFixed(2),
        });
      }

      for (const applied of pricing.applied) {
        if (!applied.promotionId || !limitedPromotionIds.has(applied.promotionId)) continue;
        await tx.orm.public.PromotionRedemption.create({
          id: crypto.randomUUID(),
          promotionId: applied.promotionId,
          userId,
          orderId,
        });
      }

      await tx.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId,
        status: INITIAL_ORDER_STATUS,
      });

      return { id: orderId, status: INITIAL_ORDER_STATUS };
    });

    let created: CreatedOrder;
    try {
      created = await attempt();
    } catch (err) {
      if (isSerializationFailure(err)) {
        created = await attempt();
      } else {
        throw err;
      }
    }

    // Best-effort: the order is already committed, so a reservation-store
    // hiccup here must not fail it. The holds also expire on their own.
    if (cartToken) {
      try {
        await ReservationService.releaseCartHolds(cartToken);
      } catch (relErr) {
        console.error('[order.service] releaseCartHolds after order', created.id, 'failed:', relErr);
      }
    }

    return created;
  }

  /**
   * The authenticated buyer's own orders, newest first, paginated. Every
   * order includes its items and `OrderPromotion` breakdown.
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async listForUser(
    userId: string,
    opts: { page?: number; limit?: number } = {},
  ) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));

    const all = await db.orm.public.Order
      .where({ userId })
      .include('orderItems', (items) => items.include('product'))
      .include('promotions')
      .all();

    const sorted = [...all].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const total = sorted.length;
    const pageOrders = sorted.slice((page - 1) * limit, page * limit);

    // Best-effort: resolve any expired-unpaid order on this page before
    // serialising. `reconcileMany` never throws.
    const reconciled = await PaymentExpiryService.reconcileMany(pageOrders);

    const data = pageOrders.map((order, i) => ({
      ...order,
      ...reconciled[i],
      orderItems: mapOrderItems(order.orderItems ?? []),
      promotions: mapOrderPromotions(order.promotions ?? []),
    }));

    return { data, total, page, limit };
  }

  /**
   * One of the authenticated buyer's own orders, with items, sorted
   * `OrderStatusHistory`, and the `OrderPromotion` breakdown. Returns
   * `NotFoundError` — never `Forbidden` — for another user's order id, so
   * order ids are not enumerable.
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async getForUser(userId: string, id: string) {
    const order = await db.orm.public.Order
      .where({ id, userId })
      .include('orderItems', (items) => items.include('product'))
      .include('promotions')
      .first();

    if (!order) throw new NotFoundError('Pedido não encontrado.');

    // Best-effort: resolve the order here if its PIX deadline has passed.
    // Runs before the status-history read below so a fresh history row
    // (appended by cancelOrder/confirmPayment) is picked up in the same
    // response. Never throws — a provider error leaves the order unchanged.
    const reconciled = await PaymentExpiryService.reconcile(order);

    const statusHistory = await db.orm.public.OrderStatusHistory.where({ orderId: id }).all();
    const sortedHistory = [...statusHistory].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );

    return {
      ...order,
      ...reconciled,
      orderItems: mapOrderItems(order.orderItems ?? []),
      promotions: mapOrderPromotions(order.promotions ?? []),
      statusHistory: sortedHistory,
    };
  }

  /**
   * Advances a verified payment confirmation: `AWAITING_PAYMENT →
   * PAYMENT_APPROVED` plus a status-history row. A conditional, single-
   * statement `UPDATE ... WHERE status = 'AWAITING_PAYMENT'` makes the
   * transition atomic, so this is a no-op — by construction, not a race —
   * whenever the order is already past `AWAITING_PAYMENT` (including a
   * concurrent duplicate delivery of the same confirmation).
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async confirmPayment(orderId: string) {
    const { order, changed } = await db.transaction(async (tx) => {
      const plan = db.raw.sql`UPDATE "Order" SET status = 'PAYMENT_APPROVED', "updatedAt" = now() WHERE id = ${orderId} AND status = 'AWAITING_PAYMENT' RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;

      if (changed) {
        await tx.orm.public.OrderStatusHistory.create({
          id: crypto.randomUUID(),
          orderId,
          status: 'PAYMENT_APPROVED',
          actor: 'gateway',
        });
      }

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed };
    });

    if (!order) throw new NotFoundError('Pedido não encontrado.');
    return { order, changed };
  }

  /**
   * Admin-initiated status advance (forward edges only).
   */
  static async advanceStatus(
    orderId: string,
    toStatus: OrderStatus,
    opts: { actorUserId: string }
  ) {
    const { order, changed } = await db.transaction(async (tx) => {
      const currentOrder = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!currentOrder) throw new NotFoundError('Pedido não encontrado.');

      assertCanTransition(currentOrder.status, toStatus, 'admin');

      const plan = db.raw.sql`UPDATE "Order" SET status = ${toStatus}, "updatedAt" = now() WHERE id = ${orderId} AND status = ${currentOrder.status} RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();
        
      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;

      if (!changed) {
        throw new ConflictError('Pedido modificado concorrentemente.', 'CONCURRENT_MODIFICATION');
      }

      await tx.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId,
        status: toStatus,
        actor: `admin:${opts.actorUserId}`,
      });

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed };
    });

    return { order, changed };
  }

  /**
   * Cancel an order.
   */
  static async cancelOrder(
    orderId: string,
    reason: string,
    opts: { actor: Actor; actorUserId?: string }
  ) {
    const actorStr = opts.actor === 'admin' ? `admin:${opts.actorUserId}` : opts.actor;

    const { order, changed, returnedStock } = await db.transaction(async (tx) => {
      const currentOrder = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!currentOrder) throw new NotFoundError('Pedido não encontrado.');

      if (currentOrder.status === 'CANCELLED') {
         return { order: currentOrder, changed: false, returnedStock: false };
      }

      assertCanTransition(currentOrder.status, 'CANCELLED', opts.actor);

      if (currentOrder.postedAt) {
         throw new ConflictError('Pedido já postado, não pode ser cancelado.', 'ALREADY_POSTED');
      }

      const plan = db.raw.sql`UPDATE "Order" SET status = 'CANCELLED', "cancellationReason" = ${reason}, "cancelledAt" = now(), "updatedAt" = now() WHERE id = ${orderId} AND status = ${currentOrder.status} AND "postedAt" IS NULL RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();

      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;

      if (!changed) {
        throw new ConflictError('Pedido modificado concorrentemente.', 'CONCURRENT_MODIFICATION');
      }

      await tx.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId,
        status: 'CANCELLED',
        reason,
        actor: actorStr,
      });

      let returnedStock = false;
      if (['AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING'].includes(currentOrder.status)) {
         const items = await tx.orm.public.OrderItem.where({ orderId }).all();
         for (const item of items) {
           if (item.batchId) {
             const batch = await tx.orm.public.Batch.where({ id: item.batchId }).first();
             if (batch) {
               await tx.orm.public.Batch.where({ id: item.batchId }).update({
                 availableQuantity: batch.availableQuantity + item.quantity
               });
             }
           }
         }
         returnedStock = true;
      }

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed: true, returnedStock };
    });

    return { order, changed, returnedStock };
  }
}
