import crypto from 'crypto';
import { db } from '@/prisma/db';
import {
  ConflictError,
  NotFoundError,
  PendingOrderExistsError,
  PriceChangedError,
  ProductLimitExceededError,
  ValidationError,
} from '@/lib/errors';
import { MAX_UNITS_PER_PRODUCT } from '@/lib/constants/cart-reservation';
import {
  CUSTOMER_CANCELLATION_REASON,
  INITIAL_ORDER_STATUS,
  OrderStatus,
  PAID_ORDER_STATUSES,
} from '@/lib/constants/order-status';
import type { DiscountType } from '@/lib/constants/promotion';
import { isValidCpf, normalizeCpf } from '@/lib/cpf';
import { PromotionService } from '@/services/promotions/promotion.service';
import { toOrderPromotionInputs } from '@/services/promotions/mapping';
import { countingRedemptionsPlan, type CountingRedemptionRow } from '@/services/promotions/counting-redemptions';
import { resolveSellableBatch, selectSellablePrice } from './resolveBatch';
import { hasConflictingSellableBatch, resolveStatusAfterSale } from '@/services/batches/batch-status.service';
import { SELLABLE_BATCH_STATUSES } from '@/lib/constants/batch-status';
import { ReservationService } from '@/services/cart/reservation.service';
import { assertCanTransition, Actor } from './orderStatusMachine';
import { canEmitNfe } from './unlaunchedItem';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';
import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { resolveIbgeFromCep } from '@/services/address/resolveIbge';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import {
  sendOrderConfirmedEmail,
  sendCancelledEmail,
  sendAdminOrderConfirmedEmail,
  sendShippedEmail,
} from '@/services/notifications/order-notification.service';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { logError } from '@/lib/log';
import type {
  CreateOrderInput,
  CreatedOrder,
  CustomerOrder,
  CustomerOrderDetail,
  CustomerOrderItem,
  CustomerOrderPromotion,
  CustomerShippingAddress,
  OwnedAddress,
  PriceCartInput,
  PriceCartResult,
  PricedLine,
} from './orders.types';

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Units a cancellation returned to a batch the system sold out that could not go back on sale (another batch of the product is already sellable). */
interface BlockedRestock {
  batchId: string;
  quantity: number;
}

/**
 * Oldest-first, minimal customer view of an order's `OrderPromotion` snapshot.
 * Rows come off `.include('promotions')`.
 */
function mapOrderPromotions(rows: readonly Record<string, unknown>[]): CustomerOrderPromotion[] {
  return [...rows]
    .sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime())
    .map((p) => ({
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      discountType: p.discountType as DiscountType,
      value: Number(p.value),
      appliedAmount: Number(p.appliedAmount),
    }));
}

/** Round a monetary value to two decimal places. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Order items trimmed to D2 fields: productId, productName, productCategory, quantity, price.
 */
function mapOrderItems(items: readonly Record<string, unknown>[]): CustomerOrderItem[] {
  return items.map((item) => {
    const product = item.product as Record<string, unknown> | null | undefined;
    return {
      productId: item.productId as string,
      productName: (product?.name as string | undefined) ?? (item.productName as string | undefined) ?? null,
      productCategory: ((product?.category as Record<string, unknown> | null | undefined)?.name as string | undefined) ?? (item.productCategory as string | undefined) ?? null,
      quantity: item.quantity as number,
      price: Number(item.price),
    };
  });
}

/** `.include('shippingAddress')`'s loosened row → a trimmed customer snapshot (or `null`). */
function mapShippingAddress(row: Record<string, unknown> | null | undefined): CustomerShippingAddress | null {
  if (!row) return null;
  return {
    cep: row.cep as string,
    street: row.street as string,
    number: row.number as string,
    complement: (row.complement as string | null) ?? null,
    district: row.district as string,
    city: row.city as string,
    state: row.state as string,
  };
}

/**
 * Explicit customer-view mapper for an order list item (D1, D2).
 * Strictly produces the 17 customer-visible fields.
 */
function toCustomerOrder(
  row: Record<string, unknown>,
  extras: {
    trackingCode?: string | null;
    trackingUrl?: string | null;
  } = {},
): CustomerOrder {
  return {
    id: row.id as string,
    status: row.status as OrderStatus,
    createdAt: row.createdAt as Date | string,
    subtotal: Number(row.subtotal),
    shipping: Number(row.shipping),
    discount: Number(row.discount),
    total: Number(row.total),
    cancellationReason: (row.cancellationReason as string | null) ?? null,
    cancelledAt: (row.cancelledAt as Date | string | null) ?? null,
    paymentExpiresAt: (row.paymentExpiresAt as Date | string | null) ?? null,
    replacedByOrderId: (row.replacedByOrderId as string | null) ?? null,
    recreatedFromOrderId: (row.recreatedFromOrderId as string | null) ?? null,
    trackingCode: extras.trackingCode ?? null,
    trackingUrl: extras.trackingUrl ?? null,
    orderItems: mapOrderItems((row.orderItems as readonly Record<string, unknown>[] | undefined) ?? []),
    promotions: mapOrderPromotions((row.promotions as readonly Record<string, unknown>[] | undefined) ?? []),
    shippingAddress: mapShippingAddress(row.shippingAddress as Record<string, unknown> | null | undefined),
  };
}

/**
 * Explicit customer-view mapper for order detail (D1, D2).
 * Adds statusHistory (status, createdAt only) and danfeUrl.
 */
function toCustomerOrderDetail(
  row: Record<string, unknown>,
  extras: {
    statusHistory: readonly Record<string, unknown>[];
    trackingCode?: string | null;
    trackingUrl?: string | null;
    danfeUrl?: string | null;
  },
): CustomerOrderDetail {
  const base = toCustomerOrder(row, extras);
  const sortedHistory = [...extras.statusHistory]
    .sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime())
    .map((h) => ({
      status: h.status as OrderStatus,
      createdAt: h.createdAt as Date | string,
    }));

  return {
    ...base,
    danfeUrl: extras.danfeUrl ?? null,
    statusHistory: sortedHistory,
  };
}

const SERIALIZATION_FAILURE_SQLSTATE = '40001';

/**
 * Detects a Postgres serialization-failure error surfaced through the ORM.
 * A conflict raised mid-transaction (e.g. from `tx.query`) carries `sqlState`
 * on the error itself; one raised at COMMIT time (`RUNTIME.TRANSACTION_
 * COMMIT_FAILED`, more likely the more a transaction reads/writes — see
 * `checkout-shipping-quote`, which added several statements here) instead
 * carries it a level or two down its `cause` chain, as either `sqlState` or
 * the raw driver's `code`. Walk the chain rather than assume a fixed depth.
 */
function isSerializationFailure(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current != null; depth++) {
    const rec = current as { sqlState?: unknown; code?: unknown; cause?: unknown };
    if (rec.sqlState === SERIALIZATION_FAILURE_SQLSTATE || rec.code === SERIALIZATION_FAILURE_SQLSTATE) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

export class OrderService {
  /**
   * Price a cart server-side: resolve each line's sellable batch, select its
   * unit price by the batch's status (see `selectSellablePrice`), sum the
   * subtotal, and delegate the discount to `PromotionService.evaluate`. Pure with respect to its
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
      const unitPrice = selectSellablePrice(batch);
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

    const declaredValue = round2(subtotal - evalResult.totalDiscount);
    const shippingQuote = await ShippingQuoteService.quoteForCart({
      toCep: input.toCep,
      toState: input.toState,
      lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      declaredValue,
    });

    const chosenOption =
      shippingQuote.options.find((o) => o.serviceId === input.shippingServiceId) ?? shippingQuote.options[0];
    const shipping = round2(chosenOption.price);
    const total = round2(subtotal + shipping - evalResult.totalDiscount);

    return {
      lines,
      subtotal,
      shipping,
      shippingServiceId: chosenOption.serviceId,
      shippingOptions: shippingQuote.options,
      shippingEstimated: chosenOption.estimated,
      applied: evalResult.applied,
      rejected: evalResult.rejected,
      discount: evalResult.totalDiscount,
      total,
      shippingQuote,
    };
  }

  /**
   * What a client may see of a priced cart: `POST /api/orders/quote` and the
   * `PRICE_CHANGED` refusal share it. Leaves out `shippingQuote` (the raw
   * carrier response, internal only).
   */
  static toClientQuote(result: PriceCartResult) {
    return {
      lines: result.lines,
      subtotal: result.subtotal,
      shipping: result.shipping,
      shippingServiceId: result.shippingServiceId,
      shippingOptions: result.shippingOptions,
      shippingEstimated: result.shippingEstimated,
      applied: result.applied,
      rejected: result.rejected,
      discount: result.discount,
      total: result.total,
    };
  }

  /** Returns `addressId` if it belongs to `userId`, else throws `NotFoundError`. */
  static async getOwnedAddress(userId: string, addressId: string): Promise<OwnedAddress> {
    const address = await db.orm.public.Address.where({ id: addressId, userId }).first();
    if (!address) throw new NotFoundError('Endereço não encontrado.');
    return {
      id: address.id,
      cep: address.cep,
      street: address.street,
      number: address.number,
      complement: address.complement ?? null,
      district: address.district,
      city: address.city,
      state: address.state,
      ibge: address.ibge ?? null,
    };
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
    input: CreateOrderInput,
    cartToken?: string,
  ): Promise<CreatedOrder> {
    // fix-cart-reservation-hoarding: at most MAX_UNITS_PER_PRODUCT units of one product per order,
    // summed across lines. Refused before any read or write, so a hand-built request cannot
    // bypass the cart's ceiling.
    const unitsByProduct = new Map<string, number>();
    for (const line of input.lines) {
      const total = (unitsByProduct.get(line.productId) ?? 0) + line.quantity;
      if (total > MAX_UNITS_PER_PRODUCT) throw new ProductLimitExceededError(MAX_UNITS_PER_PRODUCT);
      unitsByProduct.set(line.productId, total);
    }

    const user = await db.orm.public.User.where({ id: userId }).first();
    if (!user) throw new NotFoundError('Usuário não encontrado.');

    // A recipient CPF is required for NF-e emission — resolved once here,
    // before any pricing/persistence, so an unresolvable CPF fails fast with
    // nothing written. See spec "A recipient CPF is required to place an order".
    let resolvedCpf = user.cpf ? normalizeCpf(user.cpf) : null;
    if (!resolvedCpf) {
      if (!input.cpf || !isValidCpf(input.cpf)) {
        throw new ValidationError('CPF é obrigatório para a emissão da nota fiscal.');
      }
      resolvedCpf = normalizeCpf(input.cpf);
    }

    // A phone on file is required to place an order — same fail-fast placement
    // as the CPF check above, no fallback to a request-supplied value (unlike
    // CPF, which can be resolved from the request). See spec "Missing phone is
    // rejected".
    if (!user.phone) {
      throw new ValidationError('Telefone é obrigatório para finalizar o pedido.');
    }

    // fix-one-pending-order-and-buyer-cancel D2: an order past its Pix deadline is
    // resolved (cancelled, stock back) before the check below, so an expired
    // order never blocks a new one.
    const stillPending = await db.orm.public.Order.where({ userId, status: INITIAL_ORDER_STATUS }).all();
    if (stillPending.length > 0) await PaymentExpiryService.reconcileMany(stillPending);

    const priceInput: PriceCartInput = {
      lines: input.lines,
      couponCodes: input.couponCodes,
      userId,
      toCep: input.address.cep,
      toState: input.address.state,
      shippingServiceId: input.shippingServiceId,
    };
    const pricing = await this.priceCart(priceInput);

    // fix-cart-reprices-after-batch-launch: the buyer confirmed a total; if the
    // server now computes another (a batch launched, a promotion ended), write
    // nothing and hand back the refreshed quote for a new confirmation.
    if (round2(input.expectedTotal) !== pricing.total) {
      throw new PriceChangedError(this.toClientQuote(pricing));
    }

    // Outside db.transaction: never perform a network CEP lookup inside SERIALIZABLE.
    const resolvedIbge = await resolveIbgeFromCep(input.address.cep, input.address.ibge ?? null);

    const attempt = (): Promise<CreatedOrder> => db.transaction(async (tx) => {
      await tx.execute(
        db.raw.sql`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`.affectedCount().build(),
      );

      // fix-one-pending-order-and-buyer-cancel D1: one order awaiting payment per
      // account. The buyer row is locked first (lock order: user, batches,
      // promotions), so two tabs submitting at once queue here; the loser then
      // sees the winner's order (or, under SERIALIZABLE, is retried once).
      const lockUser = db.raw.sql`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      for await (const _row of tx.query(lockUser)) { /* lock only */ }

      const pending = await tx.orm.public.Order.where({ userId, status: INITIAL_ORDER_STATUS }).first();
      if (pending) {
        const payBy = pending.paymentExpiresAt ? new Date(pending.paymentExpiresAt as Date | string) : null;
        throw new PendingOrderExistsError({
          orderId: pending.id,
          total: Number(pending.total),
          payBy: payBy ? payBy.toISOString() : null,
        });
      }

      // Stock: lock, re-read, and decrement every referenced batch. Read-your-
      // own-writes within the transaction makes this correct even if two
      // lines resolve to the same batch.
      for (const line of pricing.lines) {
        const plan = db.raw.sql`SELECT "availableQuantity", "status"::text AS "status" FROM "Batch" WHERE id = ${line.batchId} FOR UPDATE`
          .returnsRow({ availableQuantity: 'pg/int4@1', status: 'pg/text@1' })
          .build();
        let current: number | null = null;
        let status: string | null = null;
        for await (const row of tx.query(plan)) {
          current = row.availableQuantity;
          status = row.status;
        }

        // fix-sold-out-batch-still-sells: re-read under the lock, so a batch the
        // admin marked sold out while this checkout ran is refused too.
        if (current === null || current < line.quantity || !status || !SELLABLE_BATCH_STATUSES.includes(status)) {
          throw new ConflictError('Estoque insuficiente para um ou mais itens do carrinho.', 'OUT_OF_STOCK');
        }

        // fix-cart-reprices-after-batch-launch: the batch can launch between
        // pricing and this lock; the unit price is re-derived under the lock so
        // an order is never written at a price the buyer did not confirm.
        const lockedBatch = await tx.orm.public.Batch.where({ id: line.batchId }).first();
        if (!lockedBatch) throw new ConflictError('Estoque insuficiente para um ou mais itens do carrinho.', 'OUT_OF_STOCK');
        const lockedPrice = selectSellablePrice({
          status: lockedBatch.status,
          preSalePrice: lockedBatch.preSalePrice === null || lockedBatch.preSalePrice === undefined ? null : Number(lockedBatch.preSalePrice),
          regularPrice: Number(lockedBatch.regularPrice),
        });
        if (round2(lockedPrice) !== round2(line.unitPrice)) {
          // The refreshed quote is built outside the aborted transaction.
          throw new PriceChangedError(null);
        }

        // fix-order-zero-stock-marks-sold-out: the sale that takes the last unit
        // closes the batch here, under the same lock, and leaves the system
        // marker so a cancellation can tell it from an admin "Esgotado".
        const remaining = current - line.quantity;
        const after = resolveStatusAfterSale(status, remaining);
        await tx.orm.public.Batch.where({ id: line.batchId }).update({
          availableQuantity: remaining,
          ...(after.soldOut ? { status: 'SOLD_OUT' as const, autoSoldOutAt: new Date() } : {}),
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

        const counting: CountingRedemptionRow[] = [];
        for await (const row of tx.query(countingRedemptionsPlan(applied.promotionId))) counting.push(row);

        if (limits.usageLimit !== null && counting.length >= limits.usageLimit) {
          throw new ConflictError('Uma das promoções aplicadas atingiu o limite de uso.', 'PROMOTION_LIMIT_REACHED');
        }
        if (limits.usageLimitPerUser !== null) {
          const userCount = counting.filter((row) => row.userId === userId).length;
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

      // The order's own row must exist before ShippingQuote.orderId (its FK)
      // can be written, so the quote is locked after Order.create and
      // Order.shippingQuoteId is set with a follow-up update.
      const shippingQuoteRow = await ShippingQuoteService.lockForOrder(
        orderId,
        pricing.shippingServiceId,
        pricing.shippingQuote,
        tx,
      );

      await tx.orm.public.OrderShippingAddress.create({
        id: crypto.randomUUID(),
        orderId,
        recipientName: user.name,
        recipientCpf: resolvedCpf,
        recipientPhone: user.phone ?? null,
        cep: input.address.cep,
        street: input.address.street,
        number: input.address.number,
        district: input.address.district,
        city: input.address.city,
        state: input.address.state,
        ibge: resolvedIbge,
        complement: input.address.complement,
        sourceAddressId: input.address.id,
      });

      await tx.orm.public.Order.where({ id: orderId }).update({
        shippingQuoteId: shippingQuoteRow.id,
        freightEstimated: pricing.shippingEstimated,
        manualHandlingRequired: pricing.shippingQuote.reason === 'NO_FIT',
      });

      if (!user.cpf) {
        await tx.orm.public.User.where({ id: userId }).update({ cpf: resolvedCpf });
      }

      return { id: orderId, status: INITIAL_ORDER_STATUS };
    });

    let created: CreatedOrder;
    try {
      try {
        created = await attempt();
      } catch (err) {
        if (isSerializationFailure(err)) {
          created = await attempt();
        } else {
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof PriceChangedError && !(err.details && err.details.quote)) {
        throw new PriceChangedError(this.toClientQuote(await this.priceCart(priceInput)));
      }
      throw err;
    }

    // Best-effort: the order is already committed, so a reservation-store
    // hiccup here must not fail it. The holds also expire on their own.
    if (cartToken) {
      try {
        await ReservationService.releaseCartHolds(cartToken);
      } catch (relErr) {
        logError('order.service', `releaseCartHolds after order ${created.id} failed`, relErr);
      }
    }

    await invalidateCatalog(pricing.lines.map((l) => l.productId));

    return created;
  }

  /**
   * Internal read of an authenticated user's order with fresh expiry & shipment
   * reconcile applied. Returns the complete row with loaded items/relations
   * for internal callers (`PixChargeService`, simulate route).
   */
  static async readOwnedOrder(userId: string, id: string) {
    const order = await db.orm.public.Order
      .where({ id, userId })
      .include('orderItems', (items) => items.include('product', (product) => product.include('category')))
      .include('promotions')
      .include('shippingAddress')
      .first();

    if (!order) throw new NotFoundError('Pedido não encontrado.');

    const reconciled = await PaymentExpiryService.reconcile(order);
    await ShipmentService.reconcileOpenShipments([id]).catch((err) => {
      logError('order.service', `reconcileOpenShipments failed for order ${id}`, err);
    });

    const fresh = (await db.orm.public.Order.where({ id }).first()) ?? reconciled;

    return {
      ...order,
      ...reconciled,
      ...fresh,
      orderItems: mapOrderItems((order.orderItems as readonly Record<string, unknown>[] | undefined) ?? []),
      promotions: (order.promotions as readonly Record<string, unknown>[] | undefined) ?? [],
      shippingAddress: order.shippingAddress,
    };
  }

  /**
   * The authenticated buyer's own orders, newest first, paginated. Every
   * order returns a minimal customer-view snapshot (D1, D2).
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async listForUser(
    userId: string,
    opts: { page?: number; limit?: number } = {},
  ): Promise<{ data: CustomerOrder[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));

    const all = await db.orm.public.Order
      .where({ userId })
      .include('orderItems', (items) => items.include('product', (product) => product.include('category')))
      .include('promotions')
      .include('shippingAddress')
      .all();

    const sorted = [...all].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const total = sorted.length;
    const pageOrders = sorted.slice((page - 1) * limit, page * limit);

    // Best-effort: resolve any expired-unpaid order on this page, and catch
    // up any shipment whose carrier webhook was missed, before serialising.
    // Neither ever throws.
    const reconciled = await PaymentExpiryService.reconcileMany(pageOrders);
    await ShipmentService.reconcileOpenShipments(pageOrders.map((o) => o.id)).catch((err) => {
      logError('order.service', 'reconcileOpenShipments failed for a page of orders', err);
    });

    // Re-read: the shipment reconcile above may have advanced an order's
    // status/postedAt independently of `reconciled` (PIX-reconcile-only).
    const freshOrders = await Promise.all(
      pageOrders.map((o) => db.orm.public.Order.where({ id: o.id }).first()),
    );
    const trackingByOrderId = await this.trackingByOrderId(pageOrders.map((o) => o.id));

    const data = pageOrders.map((order, i) => {
      const mergedRow = {
        ...order,
        ...reconciled[i],
        ...(freshOrders[i] ?? {}),
      };
      const tracking = trackingByOrderId.get(order.id);
      return toCustomerOrder(
        {
          ...mergedRow,
          orderItems: order.orderItems,
          promotions: order.promotions,
          shippingAddress: order.shippingAddress,
        },
        {
          trackingCode: tracking?.trackingCode ?? null,
          trackingUrl: tracking?.trackingUrl ?? null,
        },
      );
    });

    return { data, total, page, limit };
  }

  /** `{ trackingCode, trackingUrl }` per `orderId`'s `ORIGINAL` shipment (absent entries carry `null`s). */
  private static async trackingByOrderId(
    orderIds: readonly string[],
  ): Promise<Map<string, { trackingCode: string | null; trackingUrl: string | null }>> {
    const shipments = await Promise.all(
      orderIds.map((orderId) => db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first()),
    );
    const map = new Map<string, { trackingCode: string | null; trackingUrl: string | null }>();
    orderIds.forEach((orderId, i) => {
      const shipment = shipments[i];
      map.set(orderId, {
        trackingCode: shipment?.trackingCode ?? null,
        trackingUrl: shipment?.trackingUrl ?? null,
      });
    });
    return map;
  }

  /**
   * One of the authenticated buyer's own orders, with items, sorted
   * `OrderStatusHistory`, and the `OrderPromotion` breakdown. Returns
   * `NotFoundError` — never `Forbidden` — for another user's order id, so
   * order ids are not enumerable.
   *
   * Contract: `specs/customer-order-lifecycle/spec.md`.
   */
  static async getForUser(userId: string, id: string): Promise<CustomerOrderDetail> {
    const owned = await this.readOwnedOrder(userId, id);

    const shipment = await db.orm.public.Shipment.where({ orderId: id, type: 'ORIGINAL' }).first();
    const statusHistory = await db.orm.public.OrderStatusHistory.where({ orderId: id }).all();

    // The nota fiscal reaches the buyer with the shipment (nfe-at-dispatch):
    // never exposed before SHIPPED; a lookup failure just omits the link.
    const danfeUrl = owned.status === 'SHIPPED' || owned.status === 'DELIVERED'
      ? await FiscalService.authorizedDanfeUrl(id).catch((err) => {
          logError('order.service', `authorizedDanfeUrl failed for order ${id}`, err);
          return null;
        })
      : null;

    return toCustomerOrderDetail(owned, {
      statusHistory,
      trackingCode: shipment?.trackingCode ?? null,
      trackingUrl: shipment?.trackingUrl ?? null,
      danfeUrl,
    });
  }

  /**
   * The PIX charge description for an order: real catalog data (category,
   * name, quantity), not a generic "Pedido #123" label — one
   * `"{category} {name} {quantity}x"` segment per distinct item, comma-joined.
   * `AbacatePayService.createPixCharge` is the one that validates the result
   * against AbacatePay's known-safe character set; this only composes it.
   */
  static buildPixDescription(
    items: readonly { productName: string | null; productCategory: string | null; quantity: number }[],
  ): string {
    return items
      .map((item) => `${item.productCategory ?? ''} ${item.productName ?? ''} ${item.quantity}x`.replace(/\s+/g, ' ').trim())
      .join(', ');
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
    const { order, changed, productIds } = await db.transaction(async (tx) => {
      const plan = db.raw.sql`UPDATE "Order" SET status = 'PAYMENT_APPROVED', "updatedAt" = now() WHERE id = ${orderId} AND status = 'AWAITING_PAYMENT' RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;

      let productIds: string[] = [];
      if (changed) {
        await tx.orm.public.OrderStatusHistory.create({
          id: crypto.randomUUID(),
          orderId,
          status: 'PAYMENT_APPROVED',
          actor: 'gateway',
        });
        const items = await tx.orm.public.OrderItem.where({ orderId }).all();
        productIds = [...new Set(items.map((item) => item.productId).filter((id): id is string => Boolean(id)))];
      }

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed, productIds };
    });

    if (!order) throw new NotFoundError('Pedido não encontrado.');

    if (changed) {
      // The order entered a paid status, so the sales ranking of its products moved
      // (`storefront-live-data` "Sales changes refresh the listing order"). After commit, once:
      // a duplicate confirmation changes no row and never reaches here.
      await invalidateCatalog(productIds);
      sendOrderConfirmedEmail(orderId).catch((err) => {
        logError('order.service', `sendOrderConfirmedEmail failed for order ${orderId}`, err);
      });
      sendAdminOrderConfirmedEmail(orderId).catch((err) => {
        logError('order.service', `sendAdminOrderConfirmedEmail failed for order ${orderId}`, err);
      });
    }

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
    const { order, changed, fromStatus } = await db.transaction(async (tx) => {
      const currentOrder = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!currentOrder) throw new NotFoundError('Pedido não encontrado.');

      assertCanTransition(currentOrder.status, toStatus, 'admin');

      // Nothing ships without an authorized NF-e (manual-fulfilment D5): an
      // admin can't take an order past separation without one, whatever path
      // calls this. SHIPPED → DELIVERED stays free for orders shipped before.
      const leavesSeparation = toStatus === 'SHIPPED' || (toStatus === 'DELIVERED' && currentOrder.status !== 'SHIPPED');
      if (leavesSeparation) {
        const fiscalDocument = await FiscalService.getActiveDocument(orderId);
        if (fiscalDocument?.status !== 'AUTHORIZED') {
          throw new ConflictError('Emita ou anexe a NF-e antes: nenhum pedido sai da separação sem nota fiscal.');
        }
      }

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
      return { order, changed, fromStatus: currentOrder.status };
    });

    if (fromStatus === 'PAYMENT_APPROVED' && toStatus === 'SEPARATING') {
      await this.emitNfeOnSeparation(orderId);
    }
    // However the order reaches SHIPPED, the buyer is told — with the nota
    // fiscal (`order-lifecycle-notifications` "Shipped email with tracking").
    if (toStatus === 'SHIPPED') {
      sendShippedEmail(orderId).catch((err) => {
        logError('order.service', `sendShippedEmail failed for order ${orderId}`, err);
      });
    }

    return { order, changed };
  }

  /**
   * Best-effort NF-e request after an admin moves a paid order into
   * `SEPARATING` (`fix-presale-nfe-at-purchase`): uses `canEmitNfe` (paid,
   * non-cancelled), regardless of whether any item's batch is still `PRE_SALE`.
   * Skipped when the order already has an `AUTHORIZED` document. A failure is
   * logged and raises `NFE_EMISSION_FAILED`; it never undoes the committed
   * status change.
   */
  private static async emitNfeOnSeparation(orderId: string): Promise<void> {
    try {
      const order = await db.orm.public.Order.where({ id: orderId }).first();
      if (!canEmitNfe(order?.status)) return;

      const active = await FiscalService.getActiveDocument(orderId);
      if (active?.status === 'AUTHORIZED') return;

      await FiscalService.emitForOrder(orderId);
    } catch (err) {
      logError('order.service', `NF-e emission on separation failed for order ${orderId}`, err);
      // An unknown outcome left PROCESSING (the reconcile settles it) or an NF-e found authorized is not a
      // failed emission: no operator task.
      const after = await FiscalService.getActiveDocument(orderId).catch((readErr: unknown) => {
        logError('order.service', `reading the NF-e after a failed emission for order ${orderId} failed`, readErr);
        return null;
      });
      if (after?.status === 'PROCESSING' || after?.status === 'AUTHORIZED') return;
      await AdminTaskService.raise('NFE_EMISSION_FAILED', {
        orderId,
        title: 'Falha ao emitir NF-e na separação do pedido',
        detail: err instanceof Error ? err.message : undefined,
      }).catch(() => {});
    }
  }

  /**
   * One atomic, `system`-actor step: reads the current status inside its own
   * transaction, and — only if it's in `allowedFrom` — applies a guarded
   * `UPDATE ... WHERE status = <current>` plus a `system` history row. A
   * status outside `allowedFrom` (already advanced by an admin, or by a
   * previous carrier event) is a silent no-op — see `advanceOrderSystem`.
   */
  private static async systemAdvanceStep(orderId: string, allowedFrom: OrderStatus[], toStatus: OrderStatus) {
    return db.transaction(async (tx) => {
      const currentOrder = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!currentOrder) throw new NotFoundError('Pedido não encontrado.');

      if (!allowedFrom.includes(currentOrder.status)) {
        return { order: currentOrder, changed: false };
      }

      const plan = db.raw.sql`UPDATE "Order" SET status = ${toStatus}, "updatedAt" = now() WHERE id = ${orderId} AND status = ${currentOrder.status} RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();

      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;

      if (changed) {
        await tx.orm.public.OrderStatusHistory.create({
          id: crypto.randomUUID(),
          orderId,
          status: toStatus,
          actor: 'system',
        });
      }

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed };
    });
  }

  /**
   * Carrier-driven order advance — see `order-status-model` spec "The system
   * edges into SHIPPED/DELIVERED are driven by a verified carrier tracking
   * event". `PAYMENT_APPROVED → SHIPPED` is written as two recorded steps
   * (through `SEPARATING`) so history stays complete and the "must pass
   * through SEPARATING" invariant holds even for a `system` advance. Each
   * step is its own atomically guarded update — a concurrent admin change
   * makes the affected step a no-op instead of racing it. `changed` reflects
   * only the final step (did the order reach `toStatus` just now).
   */
  static async advanceOrderSystem(orderId: string, toStatus: 'SHIPPED' | 'DELIVERED') {
    if (toStatus === 'SHIPPED') {
      await this.systemAdvanceStep(orderId, ['PAYMENT_APPROVED'], 'SEPARATING');
      return this.systemAdvanceStep(orderId, ['SEPARATING'], 'SHIPPED');
    }
    return this.systemAdvanceStep(orderId, ['SEPARATING', 'SHIPPED'], 'DELIVERED');
  }

  /**
   * The buyer cancels their own order while it awaits payment
   * (`fix-one-pending-order-and-buyer-cancel` D3). 404 for any order that is not
   * theirs; `409 ORDER_NOT_CANCELLABLE` once it left `AWAITING_PAYMENT`, except
   * an order this buyer already cancelled, which answers as the first cancel did
   * (a double click). A payment racing the cancel is settled by the order row:
   * the loser re-reads and answers from the winner's outcome.
   */
  static async cancelOwnOrder(userId: string, orderId: string) {
    const owned = await db.orm.public.Order.where({ id: orderId, userId }).first();
    if (!owned) throw new NotFoundError('Pedido não encontrado.');

    const notCancellable = () =>
      new ConflictError('Este pedido não pode mais ser cancelado.', 'ORDER_NOT_CANCELLABLE');

    const answerFromCurrentState = async () => {
      const current = await db.orm.public.Order.where({ id: orderId, userId }).first();
      if (!current) throw new NotFoundError('Pedido não encontrado.');
      if (current.status !== 'CANCELLED') throw notCancellable();
      const byBuyer = await db.orm.public.OrderStatusHistory
        .where({ orderId, status: 'CANCELLED', actor: 'customer' })
        .first();
      if (!byBuyer) throw notCancellable();
      return { order: current, changed: false, returnedStock: false };
    };

    if (owned.status !== INITIAL_ORDER_STATUS) return answerFromCurrentState();

    try {
      return await this.cancelOrder(orderId, CUSTOMER_CANCELLATION_REASON, { actor: 'customer' });
    } catch (err) {
      if (err instanceof ConflictError && err.code === 'CONCURRENT_MODIFICATION') {
        return answerFromCurrentState();
      }
      throw err;
    }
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

    const { order, changed, returnedStock, returnedProductIds, blockedRestocks } = await db.transaction(async (tx) => {
      const currentOrder = await tx.orm.public.Order.where({ id: orderId }).first();
      if (!currentOrder) throw new NotFoundError('Pedido não encontrado.');

      if (currentOrder.status === 'CANCELLED') {
         return { order: currentOrder, changed: false, returnedStock: false, returnedProductIds: [], blockedRestocks: [] as BlockedRestock[] };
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
      const returnedProductIds: string[] = [];
      const blockedRestocks: BlockedRestock[] = [];
      const returnsStock = ['AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING'].includes(currentOrder.status);
      // Leaving a paid status (even SHIPPED, which returns no stock) moves the sales ranking.
      const leavesPaid = (PAID_ORDER_STATUSES as readonly string[]).includes(currentOrder.status);
      if (returnsStock || leavesPaid) {
         const items = await tx.orm.public.OrderItem.where({ orderId }).all();
         for (const item of items) {
           if (item.productId) returnedProductIds.push(item.productId);
           if (returnsStock && item.batchId) {
             const blocked = await this.returnStockToBatch(tx, item.batchId, item.quantity);
             if (blocked) blockedRestocks.push(blocked);
           }
         }
         returnedStock = returnsStock;
      }

      const order = await tx.orm.public.Order.where({ id: orderId }).first();
      return { order, changed: true, returnedStock, returnedProductIds, blockedRestocks };
    });

    if (changed) {
      if (returnedProductIds.length > 0) {
        await invalidateCatalog(returnedProductIds);
      }
      for (const blocked of blockedRestocks) {
        await AdminTaskService.raise('BATCH_RESTOCK_BLOCKED', {
          orderId,
          title: 'Lote esgotado recebeu unidades de volta',
          detail: `O pedido cancelado devolveu ${blocked.quantity} un. ao lote ${blocked.batchId}, que continua esgotado porque o produto já tem outro lote à venda. Revise os dois lotes.`,
        }).catch((err) => {
          logError('order.service', `BATCH_RESTOCK_BLOCKED task failed for order ${orderId}`, err);
        });
      }
      await this.cascadeCancel(orderId, reason);
      sendCancelledEmail(orderId, reason).catch((err) => {
        logError('order.service', `sendCancelledEmail failed for order ${orderId}`, err);
      });
    }

    return { order, changed, returnedStock };
  }

  /**
   * fix-order-zero-stock-marks-sold-out D3: returns `quantity` units to a batch
   * with one atomic `availableQuantity + n` (no read-then-write that could lose
   * a concurrent decrement), and puts a batch the *system* sold out back on
   * sale: `PRE_SALE` while its `launchDate` is ahead, else `ACTIVE`, marker
   * cleared. A batch the admin marked sold out (no marker) never revives, nor
   * does one whose product already has another batch on sale; the latter
   * is reported so the caller raises an operator task after the commit.
   */
  private static async returnStockToBatch(
    tx: DbTransaction,
    batchId: string,
    quantity: number,
  ): Promise<BlockedRestock | null> {
    const lock = db.raw.sql`SELECT "productId", "status"::text AS "status", ("autoSoldOutAt" IS NOT NULL) AS "systemSoldOut", ("launchDate" > now()) AS "launchAhead" FROM "Batch" WHERE id = ${batchId} FOR UPDATE`
      .returnsRow({ productId: 'pg/text@1', status: 'pg/text@1', systemSoldOut: 'pg/bool@1', launchAhead: 'pg/bool@1' })
      .build();
    let batch: { productId: string; status: string; systemSoldOut: boolean; launchAhead: boolean | null } | null = null;
    for await (const row of tx.query(lock)) batch = row;
    if (!batch) return null;

    const revivable = batch.status === 'SOLD_OUT' && batch.systemSoldOut;
    if (!revivable || (await hasConflictingSellableBatch(batch.productId, batchId))) {
      const keep = db.raw.sql`UPDATE "Batch" SET "availableQuantity" = "availableQuantity" + ${quantity} WHERE id = ${batchId}`
        .affectedCount()
        .build();
      await tx.execute(keep);
      return revivable ? { batchId, quantity } : null;
    }

    const revivedStatus = batch.launchAhead ? 'PRE_SALE' : 'ACTIVE';
    const revive = db.raw.sql`UPDATE "Batch" SET "availableQuantity" = "availableQuantity" + ${quantity}, status = ${revivedStatus}, "autoSoldOutAt" = NULL WHERE id = ${batchId}`
      .affectedCount()
      .build();
    await tx.execute(revive);
    return null;
  }

  /**
   * Post-commit cascade after an order is `CANCELLED` — see design D5:
   * cancel any non-posted `Shipment` and, when the order's NF-e is
   * `AUTHORIZED`, request its cancellation. Each step is isolated: a
   * failure raises an `AdminTask` and never rolls back the order cancel.
   */
  private static async cascadeCancel(orderId: string, reason: string): Promise<void> {
    const shipments = await db.orm.public.Shipment.where({ orderId }).all();
    for (const shipment of shipments) {
      if (shipment.postedAt || shipment.status === 'CANCELLED') continue;
      try {
        await ShipmentService.cancelShipment(shipment.id, reason);
      } catch (err) {
        await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId,
          shipmentId: shipment.id,
          title: 'Falha ao cancelar envio durante o cancelamento do pedido',
          detail: err instanceof Error ? err.message : undefined,
        }).catch(() => {});
      }
    }

    const fiscalDocument = await FiscalService.getActiveDocument(orderId);
    if (fiscalDocument?.status === 'AUTHORIZED') {
      try {
        await FiscalService.cancelForOrder(orderId, reason);
      } catch (err) {
        await AdminTaskService.raise('NFE_EMISSION_FAILED', {
          orderId,
          fiscalDocumentId: fiscalDocument.id,
          title: 'Falha ao cancelar NF-e durante o cancelamento do pedido',
          detail: err instanceof Error ? err.message : undefined,
        }).catch(() => {});
      }
    }
  }
}
