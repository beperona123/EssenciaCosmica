import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { ShippingQuoteService } from '@/services/shipping/shipping-quote.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import { FulfilmentOrchestrator } from './fulfilmentOrchestrator';
import { withSerializationRetry } from './serializationRetry';
import { AddressService } from '@/services/address.service';
import { resolveIbgeFromCep } from '@/services/address/resolveIbge';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

const ELIGIBLE_PARENT_STATUSES = ['PAYMENT_APPROVED', 'SEPARATING', 'CANCELLED'];

/** Round a monetary value to two decimal places. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface CorrectedAddressInput {
  readonly cep: string;
  readonly street: string;
  readonly number: string;
  readonly complement?: string | null;
  readonly district: string;
  readonly city: string;
  readonly state: string;
}

export interface RecreateOrderInput {
  readonly actorUserId: string;
  readonly correctedAddress?: CorrectedAddressInput;
}

export interface RecreateOrderResult {
  readonly id: string;
}

/** Everything about an unwind step, isolated so a failure raises an `AdminTask` instead of failing the recreation. */
async function unwindParentFulfilment(parentId: string): Promise<void> {
  const shipments = await db.orm.public.Shipment.where({ orderId: parentId }).all();
  for (const shipment of shipments) {
    if (shipment.postedAt || shipment.status === 'CANCELLED') continue;
    try {
      await ShipmentService.cancelShipment(shipment.id, 'Pedido recriado');
    } catch (err) {
      await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
        orderId: parentId,
        shipmentId: shipment.id,
        title: 'Falha ao cancelar envio durante a recriação do pedido',
        detail: err instanceof Error ? err.message : undefined,
      }).catch(() => {});
    }
  }

  const fiscalDocument = await FiscalService.getActiveDocument(parentId);
  if (fiscalDocument?.status === 'AUTHORIZED') {
    try {
      await FiscalService.cancelForOrder(parentId, 'Pedido recriado');
    } catch (err) {
      await AdminTaskService.raise('NFE_EMISSION_FAILED', {
        orderId: parentId,
        fiscalDocumentId: fiscalDocument.id,
        title: 'Falha ao cancelar NF-e durante a recriação do pedido',
        detail: err instanceof Error ? err.message : undefined,
      }).catch(() => {});
    }
  }
}

export class OrderRecreationService {
  /**
   * Clones a paid or cancelled order into a new already-paid order — see
   * design.md D2. One `SERIALIZABLE` transaction: guards the parent status,
   * copies items/promotions/prices verbatim (never re-priced), re-decrements
   * batch stock only when the parent was `CANCELLED` (its stock was already
   * returned), clones or corrects the shipping address (re-quoting freight
   * only when a `correctedAddress` changes the UF/CEP), and terminates the
   * parent as `REPLACED`. Post-commit, best-effort: unwinds the parent's
   * non-posted shipment and authorized NF-e when it was still
   * `PAYMENT_APPROVED`/`SEPARATING`, then runs fulfilment for the new order.
   *
   * Contract: `specs/order-recreation/spec.md`.
   */
  static async recreate(parentId: string, input: RecreateOrderInput): Promise<RecreateOrderResult> {
    // Outside the transaction: a network lookup has no place inside SERIALIZABLE.
    let resolvedIbge: string | null = null;
    if (input.correctedAddress) {
      const cepMatch = await AddressService.assertMatchesCep(input.correctedAddress);
      resolvedIbge = cepMatch?.ibge ?? null;
    } else {
      const preParentAddress = await db.orm.public.OrderShippingAddress.where({ orderId: parentId }).first();
      if (preParentAddress) {
        resolvedIbge = await resolveIbgeFromCep(
          preParentAddress.cep,
          preParentAddress.ibge ?? null,
        );
      }
    }

    const { newId, parentStatus, reDecrementedProductIds } = await withSerializationRetry(() =>
      db.transaction(async (tx) => {
      await tx.execute(db.raw.sql`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`.affectedCount().build());

      const parent = await tx.orm.public.Order.where({ id: parentId }).first();
      if (!parent) throw new NotFoundError('Pedido não encontrado.');
      if (!ELIGIBLE_PARENT_STATUSES.includes(parent.status)) {
        throw new ConflictError('Pedido não pode ser recriado neste status.', 'INVALID_STATUS');
      }

      const parentItems = await tx.orm.public.OrderItem.where({ orderId: parentId }).all();
      const parentPromotions = await tx.orm.public.OrderPromotion.where({ orderId: parentId }).all();
      const parentAddress = await tx.orm.public.OrderShippingAddress.where({ orderId: parentId }).first();
      if (!parentAddress) throw new NotFoundError('Endereço do pedido original não encontrado.');
      const parentQuote = await tx.orm.public.ShippingQuote.where({ orderId: parentId }).first();

      // fix-order-zero-stock-marks-sold-out: the re-decrement that takes the last
      // unit closes the batch in the same statement, like a new order does.
      // Batch stock: re-decrement only when the parent was CANCELLED (its
      // stock was already returned when it was cancelled) — see spec "Batch
      // stock is re-decremented only when it was returned".
      if (parent.status === 'CANCELLED') {
        for (const item of parentItems) {
          if (!item.batchId) continue;
          const plan = db.raw.sql`UPDATE "Batch" SET "availableQuantity" = "availableQuantity" - ${item.quantity}, "autoSoldOutAt" = CASE WHEN "availableQuantity" - ${item.quantity} <= 0 AND status IN ('ACTIVE', 'PRE_SALE') THEN now() ELSE "autoSoldOutAt" END, status = CASE WHEN "availableQuantity" - ${item.quantity} <= 0 AND status IN ('ACTIVE', 'PRE_SALE') THEN 'SOLD_OUT' ELSE status END WHERE id = ${item.batchId} AND "availableQuantity" >= ${item.quantity} RETURNING id`
            .returnsRow({ id: 'pg/text@1' })
            .build();
          let ok = false;
          for await (const _row of tx.query(plan)) ok = true;
          if (!ok) {
            throw new ConflictError('Estoque insuficiente para recriar o pedido.', 'OUT_OF_STOCK');
          }
        }
      }

      const newId = crypto.randomUUID();

      await tx.orm.public.Order.create({
        id: newId,
        userId: parent.userId,
        status: 'PAYMENT_APPROVED',
        subtotal: parent.subtotal,
        shipping: parent.shipping,
        discount: parent.discount,
        total: parent.total,
        recreatedFromOrderId: parentId,
        paidViaRecreation: true,
        updatedAt: new Date(),
      });

      for (const item of parentItems) {
        await tx.orm.public.OrderItem.create({
          id: crypto.randomUUID(),
          orderId: newId,
          productId: item.productId,
          batchId: item.batchId,
          quantity: item.quantity,
          price: item.price,
        });
      }

      for (const promo of parentPromotions) {
        await tx.orm.public.OrderPromotion.create({
          id: crypto.randomUUID(),
          orderId: newId,
          promotionId: promo.promotionId,
          code: promo.code,
          name: promo.name,
          discountType: promo.discountType,
          value: promo.value,
          targetType: promo.targetType,
          appliedAmount: promo.appliedAmount,
        });
      }

      const correctedAddress = input.correctedAddress;
      const changesDestination =
        !!correctedAddress &&
        (correctedAddress.state !== parentAddress.state || correctedAddress.cep !== parentAddress.cep);

      await tx.orm.public.OrderShippingAddress.create({
        id: crypto.randomUUID(),
        orderId: newId,
        recipientName: parentAddress.recipientName,
        recipientCpf: parentAddress.recipientCpf,
        recipientPhone: parentAddress.recipientPhone,
        cep: correctedAddress ? correctedAddress.cep : parentAddress.cep,
        street: correctedAddress ? correctedAddress.street : parentAddress.street,
        number: correctedAddress ? correctedAddress.number : parentAddress.number,
        district: correctedAddress ? correctedAddress.district : parentAddress.district,
        city: correctedAddress ? correctedAddress.city : parentAddress.city,
        state: correctedAddress ? correctedAddress.state : parentAddress.state,
        ibge: resolvedIbge,
        complement: correctedAddress ? (correctedAddress.complement ?? null) : parentAddress.complement,
        sourceAddressId: null,
      });

      if (changesDestination && parentItems.length > 0) {
        const declaredValue = round2(Number(parent.subtotal) - Number(parent.discount));
        const requoted = await ShippingQuoteService.quoteForCart({
          toCep: correctedAddress!.cep,
          toState: correctedAddress!.state,
          lines: parentItems.map((item) => ({ productId: item.productId, quantity: item.quantity })),
          declaredValue,
        });
        const chosenOption =
          requoted.options.find((o) => o.serviceId === parentQuote?.serviceId) ??
          requoted.options.reduce((min, o) => (o.price < min.price ? o : min), requoted.options[0]);

        const shippingQuoteRow = await ShippingQuoteService.lockForOrder(newId, chosenOption.serviceId, requoted, tx);

        const newShipping = round2(chosenOption.price);
        const newTotal = round2(declaredValue + newShipping);

        await tx.orm.public.Order.where({ id: newId }).update({
          shippingQuoteId: shippingQuoteRow.id,
          shipping: newShipping.toFixed(2),
          total: newTotal.toFixed(2),
          freightEstimated: requoted.estimated,
          updatedAt: new Date(),
        });
      } else if (parentQuote) {
        const clonedQuote = await tx.orm.public.ShippingQuote.create({
          id: crypto.randomUUID(),
          orderId: newId,
          provider: parentQuote.provider,
          source: parentQuote.source,
          fromCep: parentQuote.fromCep,
          toCep: parentQuote.toCep,
          serviceId: parentQuote.serviceId,
          serviceName: parentQuote.serviceName,
          carrier: parentQuote.carrier,
          price: parentQuote.price,
          insuranceValue: parentQuote.insuranceValue,
          deliveryDays: parentQuote.deliveryDays,
          deliveryRangeMin: parentQuote.deliveryRangeMin,
          deliveryRangeMax: parentQuote.deliveryRangeMax,
          packedWeightGrams: parentQuote.packedWeightGrams,
          packedHeightMm: parentQuote.packedHeightMm,
          packedWidthMm: parentQuote.packedWidthMm,
          packedLengthMm: parentQuote.packedLengthMm,
          packageCount: parentQuote.packageCount,
          packagesJson: parentQuote.packagesJson,
          isEstimated: parentQuote.isEstimated,
          rawResponseJson: parentQuote.rawResponseJson,
          lockedAt: parentQuote.lockedAt,
          expiresAt: parentQuote.expiresAt,
        });

        await tx.orm.public.Order.where({ id: newId }).update({
          shippingQuoteId: clonedQuote.id,
          updatedAt: new Date(),
        });
      }

      // Parent → REPLACED, atomically guarded against a concurrent change
      // (e.g. a PIX-expiry auto-cancel or a second recreate click) since the
      // status was first read.
      const plan = db.raw.sql`UPDATE "Order" SET status = 'REPLACED', "replacedByOrderId" = ${newId}, "updatedAt" = now() WHERE id = ${parentId} AND status = ${parent.status} RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build();
      let changed = false;
      for await (const _row of tx.query(plan)) changed = true;
      if (!changed) {
        throw new ConflictError('Pedido modificado concorrentemente.', 'CONCURRENT_MODIFICATION');
      }

      await tx.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId: parentId,
        status: 'REPLACED',
        actor: `admin:${input.actorUserId}`,
        reason: `Pedido recriado (#${newId})`,
      });
      await tx.orm.public.OrderStatusHistory.create({
        id: crypto.randomUUID(),
        orderId: newId,
        status: 'PAYMENT_APPROVED',
        actor: `admin:${input.actorUserId}`,
        reason: `Recriado de #${parentId}`,
      });

      return {
        newId,
        parentStatus: parent.status,
        reDecrementedProductIds: parent.status === 'CANCELLED' ? parentItems.map((item) => item.productId) : [],
      };
    }),
    );

    if (reDecrementedProductIds.length > 0) {
      await invalidateCatalog(reDecrementedProductIds);
    }

    if (parentStatus === 'PAYMENT_APPROVED' || parentStatus === 'SEPARATING') {
      await unwindParentFulfilment(parentId);
    }
    await FulfilmentOrchestrator.onPaymentApproved(newId);

    return { id: newId };
  }
}
