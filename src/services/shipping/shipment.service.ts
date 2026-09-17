import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ConflictError, InfrastructureError, NotFoundError, ValidationError } from '@/lib/errors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { CORREIOS_BOUNDS } from './correios-bounds';
import { flattenItems, solve, toCorreiosBounds } from './packing.service';
import type { Box, CartLine, PackConfig, PackItem, PackOverride, Package as PackedPackage } from './packing.service';
import { SuperFreteService } from './superfrete.service';
import type { SuperFreteCartAddress } from './superfrete.service';
import { ShippingQuoteService } from './shipping-quote.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { AdminTaskService } from '@/services/admin/admin-task.service';

/** Deep-clones a value into the plain shape a `Json` column expects. */
function toJson(value: unknown) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** One unit per `PackItem` — collapses back into a productId→quantity list for `ShipmentPackage.contentsJson`. */
function summarizeContents(items: readonly PackItem[]): Array<{ productId: string; quantity: number }> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.productId, (counts.get(item.productId) ?? 0) + 1);
  return [...counts.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

export interface DispatchResult {
  shipmentId: string;
  ok: boolean;
  error?: string;
  taskId?: string;
  trackingCode?: string | null;
}

export interface PrintResult {
  shipmentId: string;
  ok: boolean;
  labelUrl?: string;
  error?: string;
}

const OPEN_STATUSES = new Set(['DRAFT', 'QUOTE_LOCKED']);

/**
 * Turns a paid order into a posted parcel — see `shipment-fulfilment`
 * capability and design D3. `createDraft` runs the packing solver and
 * freezes an address snapshot on payment approval; `dispatch` is the manual,
 * guarded, bulk "Despachar" action that buys the SuperFrete label.
 */
export class ShipmentService {
  /**
   * Idempotent: a second call for an order that already has an `ORIGINAL`
   * shipment is a no-op. Re-runs the packing solver fresh; on `NO_FIT`/
   * `EXCEEDS_MAX_BOXES` (or missing product dims) falls back to one package
   * sized from the already-locked `ShippingQuote` and raises `PACKING_NO_FIT`.
   */
  static async createDraft(orderId: string) {
    const existing = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    if (existing) return existing;

    const order = await db.orm.public.Order
      .where({ id: orderId })
      .include('orderItems', (items) => items.include('product'))
      .include('shippingAddress')
      .include('shippingQuote')
      .first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');

    const address = order.shippingAddress as Record<string, unknown> | null | undefined;
    if (!address) throw new ValidationError('Pedido sem endereço de entrega.');
    const quote = order.shippingQuote as Record<string, unknown> | null | undefined;
    if (!quote) throw new ValidationError('Pedido sem cotação de frete.');

    const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
    const packages = await this.solvePackages(items);

    const shipment = await db.orm.public.Shipment.create({
      id: crypto.randomUUID(),
      orderId,
      sequence: 1,
      type: 'ORIGINAL',
      status: 'DRAFT',
      shippingQuoteId: quote.id as string,
      toName: address.recipientName as string,
      toCpf: (address.recipientCpf as string | null) ?? null,
      toPhone: (address.recipientPhone as string | null) ?? null,
      toCep: address.cep as string,
      toStreet: address.street as string,
      toNumber: address.number as string,
      toDistrict: address.district as string,
      toCity: address.city as string,
      toState: address.state as string,
      toComplement: (address.complement as string | null) ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    if (packages) {
      let sequence = 1;
      for (const pkg of packages) {
        await db.orm.public.ShipmentPackage.create({
          id: crypto.randomUUID(),
          shipmentId: shipment.id,
          sequence: sequence++,
          packagingOptionId: pkg.packagingOptionId,
          weightGrams: pkg.weightGrams,
          heightMm: pkg.heightMm,
          widthMm: pkg.widthMm,
          lengthMm: pkg.lengthMm,
          contentsJson: toJson(summarizeContents(pkg.contents)),
          createdAt: new Date(),
        });
      }
    } else {
      await db.orm.public.ShipmentPackage.create({
        id: crypto.randomUUID(),
        shipmentId: shipment.id,
        sequence: 1,
        packagingOptionId: null,
        weightGrams: quote.packedWeightGrams as number,
        heightMm: quote.packedHeightMm as number,
        widthMm: quote.packedWidthMm as number,
        lengthMm: quote.packedLengthMm as number,
        contentsJson: toJson(items.map((i) => ({ productId: i.productId, quantity: i.quantity }))),
        createdAt: new Date(),
      });
      await AdminTaskService.raise('PACKING_NO_FIT', {
        orderId,
        shipmentId: shipment.id,
        title: 'Sem embalagem compatível para o pedido',
        detail: 'A solução de empacotamento não encontrou uma caixa ativa compatível; usando as dimensões da cotação.',
      });
    }

    return shipment;
  }

  /** Runs the packing solver over `orderItems`; `null` signals a fallback is needed (missing dims or no fit). */
  private static async solvePackages(orderItems: readonly Record<string, unknown>[]): Promise<PackedPackage[] | null> {
    const hasMissingDims = orderItems.some((item) => {
      const product = item.product as Record<string, unknown> | null | undefined;
      return (
        !product ||
        product.weightGrams == null ||
        product.heightMm == null ||
        product.widthMm == null ||
        product.lengthMm == null
      );
    });
    if (hasMissingDims) return null;

    const cartLines: CartLine[] = orderItems.map((item) => {
      const product = item.product as Record<string, unknown>;
      return {
        productId: item.productId as string,
        quantity: item.quantity as number,
        heightMm: product.heightMm as number,
        widthMm: product.widthMm as number,
        lengthMm: product.lengthMm as number,
        weightGrams: product.weightGrams as number,
      };
    });
    const packItems = flattenItems(cartLines);

    const config = await getStoreConfig();
    const activeBoxes = await db.orm.public.PackagingOption.where({ isActive: true }).all();
    const activeBoxIds = new Set(activeBoxes.map((b) => b.id));
    const allOverrides = await db.orm.public.PackagingOptionProduct.all();
    const overrides: PackOverride[] = allOverrides
      .filter((o) => activeBoxIds.has(o.packagingOptionId))
      .map((o) => ({ packagingOptionId: o.packagingOptionId, productId: o.productId, fits: o.fits, maxQuantity: o.maxQuantity }));
    const boxes: Box[] = activeBoxes.map((b) => ({
      id: b.id,
      innerDimsMmDesc: [b.innerHeightMm, b.innerWidthMm, b.innerLengthMm].sort((a, c) => c - a) as [number, number, number],
      innerVolumeMm3: b.innerHeightMm * b.innerWidthMm * b.innerLengthMm,
      maxWeightGrams: b.maxWeightGrams,
      emptyWeightGrams: b.emptyWeightGrams,
    }));
    const packConfig: PackConfig = {
      fillFactor: Number(config.packingFillFactor),
      maxBoxes: config.packingMaxBoxes,
      correios: CORREIOS_BOUNDS,
    };

    const result = solve(packItems, boxes, overrides, packConfig);
    return result.ok ? result.packages : null;
  }

  /**
   * The "Despachar" bulk action. Per shipment whose `status` is `DRAFT` or
   * `QUOTE_LOCKED`: requires every item's batch `ACTIVE` (else
   * `PRE_SALE_ITEM_PENDING`), re-validates the freight quote, checks the
   * wallet balance and label headroom against one shared `getUser()` call
   * for the whole batch (else `WALLET_LOW_BALANCE`/`LABEL_CAP_REACHED`),
   * requires an `AUTHORIZED` NF-e (else `NFE_EMISSION_FAILED`), then buys the
   * label. A shipment already past `DRAFT`/`QUOTE_LOCKED` is a no-op — repeat
   * calls never buy a second label. Per-shipment failures never abort the
   * batch. See `shipment-fulfilment` spec "Dispatch buys the label under
   * preflight guards".
   */
  static async dispatch(shipmentIds: string[], opts: { actorUserId: string }): Promise<DispatchResult[]> {
    if (shipmentIds.length === 0) return [];

    const dateBucket = new Date().toISOString().slice(0, 10);
    const batchKeySeed = [...shipmentIds].sort().join(',');
    // Per-shipment, not per-batch: `dispatchIdempotencyKey` is `@unique` on
    // `Shipment`, so every shipment in a multi-shipment batch needs its own
    // value — still deterministic for a retried identical batch call.
    const idempotencyKeyFor = (shipmentId: string) =>
      crypto.createHash('sha256').update(`${shipmentId}:${batchKeySeed}:${dateBucket}`).digest('hex');

    const results: DispatchResult[] = [];
    const eligible: Array<{ shipment: Record<string, unknown>; order: Record<string, unknown> }> = [];

    for (const shipmentId of shipmentIds) {
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      if (!shipment) {
        results.push({ shipmentId, ok: false, error: 'NOT_FOUND' });
        continue;
      }

      if (!OPEN_STATUSES.has(shipment.status)) {
        results.push({ shipmentId, ok: true });
        continue;
      }

      const order = await db.orm.public.Order
        .where({ id: shipment.orderId })
        .include('orderItems', (items) => items.include('batch'))
        .include('shippingQuote')
        .first();
      if (!order) {
        results.push({ shipmentId, ok: false, error: 'ORDER_NOT_FOUND' });
        continue;
      }

      const orderItems = (order.orderItems ?? []) as Array<Record<string, unknown>>;
      const unlaunched = orderItems.find((item) => (item.batch as Record<string, unknown> | null | undefined)?.status !== 'ACTIVE');
      if (unlaunched) {
        const task = await AdminTaskService.raise('PRE_SALE_ITEM_PENDING', {
          orderId: order.id as string,
          shipmentId: shipment.id as string,
          title: 'Item em pré-venda impede o despacho',
          detail: `Produto ${unlaunched.productId} ainda não está ativo.`,
        });
        results.push({ shipmentId, ok: false, error: 'PRE_SALE_ITEM_PENDING', taskId: task.id });
        continue;
      }

      await ShippingQuoteService.relock(order.id as string).catch(() => {});

      eligible.push({ shipment, order });
    }

    if (eligible.length === 0) return results;

    let user: { balance: number; limits: { shipmentsAvailable: number } };
    try {
      user = await SuperFreteService.getUser();
    } catch {
      for (const { shipment, order } of eligible) {
        const task = await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: order.id as string,
          shipmentId: shipment.id as string,
          title: 'Falha ao consultar a carteira SuperFrete',
        });
        results.push({ shipmentId: shipment.id as string, ok: false, error: 'SHIPMENT_EXCEPTION', taskId: task.id });
      }
      return results;
    }

    let remainingBalance = user.balance;
    let remainingLabels = user.limits.shipmentsAvailable;

    for (const { shipment, order } of eligible) {
      const shipmentId = shipment.id as string;
      const quote = order.shippingQuote as Record<string, unknown> | null | undefined;
      const estimatedCost = quote ? Number(quote.price) : 0;

      if (remainingLabels <= 0) {
        const task = await AdminTaskService.raise('LABEL_CAP_REACHED', {
          orderId: order.id as string,
          shipmentId,
          title: 'Limite de etiquetas simultâneas atingido',
        });
        results.push({ shipmentId, ok: false, error: 'LABEL_CAP_REACHED', taskId: task.id });
        continue;
      }
      if (remainingBalance < estimatedCost) {
        const task = await AdminTaskService.raise('WALLET_LOW_BALANCE', {
          orderId: order.id as string,
          shipmentId,
          title: 'Saldo insuficiente na carteira SuperFrete',
          detail: `Saldo disponível: R$ ${remainingBalance.toFixed(2)}; custo estimado: R$ ${estimatedCost.toFixed(2)}.`,
        });
        results.push({ shipmentId, ok: false, error: 'WALLET_LOW_BALANCE', taskId: task.id });
        continue;
      }

      const fiscalDocument = await FiscalService.getActiveDocument(order.id as string);
      if (!fiscalDocument || fiscalDocument.status !== 'AUTHORIZED' || !fiscalDocument.chave) {
        const task = await AdminTaskService.raise('NFE_EMISSION_FAILED', {
          orderId: order.id as string,
          shipmentId,
          fiscalDocumentId: fiscalDocument?.id ?? null,
          title: 'NF-e não autorizada — despacho bloqueado',
        });
        results.push({ shipmentId, ok: false, error: 'NFE_EMISSION_FAILED', taskId: task.id });
        continue;
      }

      if (!shipment.packagingConfirmedAt) {
        const task = await AdminTaskService.raise('PACKAGING_NOT_CONFIRMED', {
          orderId: order.id as string,
          shipmentId,
          title: 'Embalagem não confirmada — despacho bloqueado',
        });
        results.push({ shipmentId, ok: false, error: 'PACKAGING_NOT_CONFIRMED', taskId: task.id });
        continue;
      }

      remainingBalance -= estimatedCost;
      remainingLabels -= 1;

      try {
        const outcome = await this.buyLabel(
          shipment,
          order,
          { id: fiscalDocument.id, chave: fiscalDocument.chave, numero: fiscalDocument.numero ?? undefined },
          idempotencyKeyFor(shipmentId),
        );
        results.push({ shipmentId, ok: true, trackingCode: outcome.trackingCode });
      } catch (err) {
        const task = await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: order.id as string,
          shipmentId,
          title: 'Falha ao comprar etiqueta na SuperFrete',
          detail: err instanceof Error ? err.message : undefined,
        });
        results.push({ shipmentId, ok: false, error: 'SHIPMENT_EXCEPTION', taskId: task.id });
      }
    }

    void opts;
    return results;
  }

  /** `/cart` + `/checkout`, then persists the purchased label on the shipment. */
  private static async buyLabel(
    shipment: Record<string, unknown>,
    order: Record<string, unknown>,
    fiscalDocument: { id: string; chave: string; numero?: string | null },
    dispatchIdempotencyKey: string,
  ): Promise<{ trackingCode: string | null }> {
    const config = await getStoreConfig();
    const packages = await db.orm.public.ShipmentPackage.where({ shipmentId: shipment.id as string }).all();
    const quote = order.shippingQuote as Record<string, unknown> | null | undefined;

    const from: SuperFreteCartAddress = {
      name: (config.razaoSocial || config.nomeFantasia || 'Loja') as string,
      phone: null,
      document: config.cnpj || null,
      postalCode: config.superFreteFromCep,
      address: config.logradouro,
      number: config.numero,
      complement: config.complemento ?? null,
      district: config.bairro,
      city: config.municipio,
      stateAbbr: config.uf,
    };
    const to: SuperFreteCartAddress = {
      name: shipment.toName as string,
      phone: (shipment.toPhone as string | null) ?? null,
      document: (shipment.toCpf as string | null) ?? null,
      postalCode: shipment.toCep as string,
      address: shipment.toStreet as string,
      number: shipment.toNumber as string,
      complement: (shipment.toComplement as string | null) ?? null,
      district: shipment.toDistrict as string,
      city: shipment.toCity as string,
      stateAbbr: shipment.toState as string,
    };
    const volumes = packages.map((pkg) => {
      const bounds = toCorreiosBounds([pkg.lengthMm, pkg.widthMm, pkg.heightMm], pkg.weightGrams);
      return { heightCm: bounds.heightCm, widthCm: bounds.widthCm, lengthCm: bounds.lengthCm, weightKg: bounds.weightKg };
    });

    const cart = await SuperFreteService.createCart({
      serviceId: quote ? Number(quote.serviceId) : 0,
      from,
      to,
      volumes,
      insuranceValue: quote ? Number(quote.insuranceValue) : 0,
      nonCommercial: false,
      invoiceKey: fiscalDocument.chave,
      invoiceNumber: fiscalDocument.numero ?? undefined,
      tag: order.id as string,
      tagUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/admin/orders/${order.id}`,
    });

    const [checkoutResult] = await SuperFreteService.checkout([cart.orderId]);

    const updated = await db.orm.public.Shipment.where({ id: shipment.id as string }).update({
      superfreteOrderId: cart.orderId,
      price: cart.price.toFixed(2),
      trackingCode: checkoutResult?.trackingCode ?? null,
      trackingUrl: checkoutResult?.trackingUrl ?? null,
      labelUrl: checkoutResult?.labelUrl ?? null,
      fiscalDocumentId: fiscalDocument.id,
      status: 'LABEL_PURCHASED',
      generatedAt: new Date(),
      dispatchIdempotencyKey,
      updatedAt: new Date(),
    });
    if (!updated) throw new InfrastructureError('Falha ao atualizar envio após compra da etiqueta.');

    return { trackingCode: checkoutResult?.trackingCode ?? null };
  }

  /** `/tag/print` for `LABEL_PURCHASED` shipments, moving each to `PRINTED`. */
  static async printLabels(shipmentIds: string[]): Promise<PrintResult[]> {
    const results: PrintResult[] = [];

    for (const shipmentId of shipmentIds) {
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      if (!shipment || shipment.status !== 'LABEL_PURCHASED' || !shipment.superfreteOrderId) {
        results.push({ shipmentId, ok: false, error: 'NOT_PRINTABLE' });
        continue;
      }

      try {
        const printed = await SuperFreteService.printTag([shipment.superfreteOrderId]);
        const updated = await db.orm.public.Shipment.where({ id: shipmentId }).update({
          labelUrl: printed.url,
          status: 'PRINTED',
          updatedAt: new Date(),
        });
        if (!updated) throw new InfrastructureError('Falha ao atualizar envio após impressão da etiqueta.');
        results.push({ shipmentId, ok: true, labelUrl: updated.labelUrl ?? printed.url });
      } catch {
        results.push({ shipmentId, ok: false, error: 'PRINT_FAILED' });
      }
    }

    return results;
  }

  /**
   * Cancels a not-yet-posted shipment: asks SuperFrete to cancel the order
   * (when one was bought) and sets `status = CANCELLED`. Refuses once
   * `postedAt` is set — see spec "A shipment can be cancelled only before it
   * is posted".
   */
  static async cancelShipment(shipmentId: string, reason: string) {
    const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    if (!shipment) throw new NotFoundError('Envio não encontrado.');
    if (shipment.postedAt) throw new ConflictError('Envio já postado, não pode ser cancelado.', 'ALREADY_POSTED');

    if (shipment.superfreteOrderId) {
      await SuperFreteService.cancelOrder(shipment.superfreteOrderId, reason);
    }

    const updated = await db.orm.public.Shipment.where({ id: shipmentId }).update({
      status: 'CANCELLED',
      canceledAt: new Date(),
      cancelReason: reason,
      updatedAt: new Date(),
    });
    if (!updated) throw new InfrastructureError('Falha ao cancelar envio.');
    return updated;
  }
}
