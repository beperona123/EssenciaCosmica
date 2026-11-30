import crypto from 'crypto';
import { db } from '@/prisma/db';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { ConflictError, ExternalServiceError, InfrastructureError, NotFoundError, ServiceUnavailableError, ValidationError } from '@/lib/errors';
import { getTier, publicAppUrl } from '@/lib/env';
import { get as getStoreConfig, assertConfigured } from '@/services/config/store-config.service';
import { CORREIOS_BOUNDS } from './correiosBounds';
import { flattenItems, solve, toCorreiosBounds } from './packing.service';
import type { Box, CartLine, PackConfig, PackItem, PackOverride, Package as PackedPackage } from './packing.service';
import { getActivePackagingOptions } from './packaging-catalog.service';
import { SuperFreteService } from './superfrete.service';
import type { SuperFreteCartAddress, SuperFreteCheckoutResult } from './superfrete.service';
import { ShippingQuoteService } from './shipping-quote.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { INVALID_CHAVE_SENTENCE, isValidChaveDv } from '@/services/fiscal/nfeXml';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import { logError, logWarn } from '@/lib/log';
import { recordHandledFailure } from '@/lib/handledFailure';
import { adminFailureText, ADMIN_FAILURE_SENTENCES } from '@/lib/adminFailureText';
import { AMBIGUOUS_CHECKOUT_STATUSES } from '@/lib/ambiguousStatuses';
import { OrderService } from '@/services/orders/order.service';
import { findUnlaunchedItem } from '@/services/orders/unlaunchedItem';
import {
  sendShippedEmail,
  sendDeliveredEmail,
  sendAdminOrderShippedEmail,
  sendAdminOrderDeliveredEmail,
} from '@/services/notifications/order-notification.service';
import { scheduleDevShipmentSimulation } from './devShipmentSimulator';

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

export type DispatchResultCode =
  | 'WALLET_LOW_BALANCE'
  | 'LABEL_CAP_REACHED'
  | 'NFE_EMISSION_FAILED'
  | 'PACKAGING_NOT_CONFIRMED'
  | 'PRE_SALE_ITEM_PENDING'
  | 'STORE_CONFIG_INCOMPLETE'
  | 'SHIPMENT_EXCEPTION'
  | 'NOT_FOUND'
  | 'ORDER_NOT_FOUND'
  | 'NOT_PRINTABLE'
  | 'PRINT_FAILED';

export interface DispatchMessageContext {
  balance?: number;
  cost?: number;
  detail?: string;
  unlaunchedProductId?: string;
}

export interface DispatchResultMessageResult {
  message: string;
  actionUrl?: string;
}

const SUPERFRETE_CREDITS_URL_SANDBOX = 'https://sandbox.superfrete.com/#/account/credits';
const SUPERFRETE_CREDITS_URL_PRODUCTION = 'https://app.superfrete.com/#/account/credits';

export function superfreteCreditsUrl(): string {
  try {
    return getTier() === 'production' ? SUPERFRETE_CREDITS_URL_PRODUCTION : SUPERFRETE_CREDITS_URL_SANDBOX;
  } catch {
    return SUPERFRETE_CREDITS_URL_SANDBOX;
  }
}

const DISPATCH_RESULT_MESSAGE_BUILDERS: Record<
  DispatchResultCode,
  (ctx?: DispatchMessageContext) => DispatchResultMessageResult
> = {
  WALLET_LOW_BALANCE: (ctx) => {
    const bal = ctx?.balance != null ? ctx.balance.toFixed(2) : '0.00';
    const cost = ctx?.cost != null ? ctx.cost.toFixed(2) : '0.00';
    return {
      message: `Saldo insuficiente na carteira SuperFrete (disponível: R$ ${bal}; custo estimado: R$ ${cost}). Recarregue a carteira para prosseguir com o despacho.`,
      actionUrl: superfreteCreditsUrl(),
    };
  },
  PACKAGING_NOT_CONFIRMED: () => ({
    message: 'Confirme a embalagem antes de despachar o envio.',
  }),
  LABEL_CAP_REACHED: () => ({
    message: 'Limite de etiquetas simultâneas atingido na SuperFrete. Aguarde a conclusão dos envios em andamento.',
  }),
  NFE_EMISSION_FAILED: () => ({
    message: 'NF-e não autorizada. Autorize a nota fiscal antes de despachar o envio.',
  }),
  PRE_SALE_ITEM_PENDING: (ctx) => ({
    message: ctx?.detail
      ? `Item em pré-venda impede o despacho: ${ctx.detail}`
      : 'Item em pré-venda ainda não está ativo e impede o despacho.',
  }),
  STORE_CONFIG_INCOMPLETE: () => ({
    message: 'Configuração da loja incompleta impede o despacho. Preencha os dados nas configurações.',
  }),
  SHIPMENT_EXCEPTION: (ctx) => ({
    // `detail` is always a fixed sentence from `adminFailureText`, never error text: it is the message as is.
    message: ctx?.detail ? ctx.detail : 'Falha ao processar envio com a SuperFrete.',
  }),
  NOT_FOUND: () => ({
    message: 'Envio não encontrado.',
  }),
  ORDER_NOT_FOUND: () => ({
    message: 'Pedido do envio não encontrado.',
  }),
  NOT_PRINTABLE: () => ({
    message: 'Envio não está pronto para impressão de etiqueta.',
  }),
  PRINT_FAILED: () => ({
    message: 'Falha ao imprimir etiqueta na SuperFrete.',
  }),
};

export function dispatchResultMessage(
  code: DispatchResultCode,
  ctx?: DispatchMessageContext,
): DispatchResultMessageResult {
  const builder = DISPATCH_RESULT_MESSAGE_BUILDERS[code];
  if (!builder) {
    return { message: 'Despacho bloqueado por motivo desconhecido.' };
  }
  return builder(ctx);
}

export interface DispatchResult {
  shipmentId: string;
  ok: boolean;
  error?: DispatchResultCode | string;
  message?: string;
  actionUrl?: string;
  taskId?: string;
  trackingCode?: string | null;
  /** The label is linked and SuperFrete has not confirmed it yet. */
  awaitingConfirmation?: boolean;
}

export interface PrintResult {
  shipmentId: string;
  ok: boolean;
  labelUrl?: string;
  error?: DispatchResultCode | string;
  message?: string;
  actionUrl?: string;
}

type ShipmentStatus = Awaited<ReturnType<typeof db.orm.public.Shipment.all>>[number]['status'];

const OPEN_STATUS_LIST = ['DRAFT', 'QUOTE_LOCKED'] as const;

/** No label confirmed yet. With a `superfreteOrderId`, the label is linked and waits for SuperFrete's confirmation. */
export const OPEN_SHIPMENT_STATUSES: ReadonlySet<string> = new Set(OPEN_STATUS_LIST);

/** A label SuperFrete still reports `pending` this long after it was linked was never paid (observed confirmation: 3 s). */
const UNPAID_LABEL_AFTER_MS = 10 * 60 * 1000;

/** The title of the task that says a paid label is no longer linked to its shipment (shared by the raise and by the checks that must not overwrite it). */
const paidLabelTaskTitle = (superfreteOrderId: string) => `A etiqueta ${superfreteOrderId} foi paga na SuperFrete mas não ficou ligada ao envio`;

function isAwaitingConfirmation(shipment: { status: string; superfreteOrderId?: string | null }): boolean {
  return OPEN_SHIPMENT_STATUSES.has(shipment.status) && Boolean(shipment.superfreteOrderId);
}

/**
 * Whether the checkout failed with a 4xx other than 408/409. The label of such a failure is released so the shipment
 * can be dispatched again, but the code alone does not prove the wallet is untouched (which 4xx are certain refusals
 * is the open question of `fix-checkout-refusal-ambiguity`): a bulk dispatch reads the wallet again to learn it.
 */
function isCheckoutRefused(err: unknown): boolean {
  const status = err instanceof ExternalServiceError ? err.provider?.status : undefined;
  return status !== undefined && status >= 400 && status < 500 && !AMBIGUOUS_CHECKOUT_STATUSES.has(status);
}

/**
 * Errors of a purchase that certainly debited nothing because it failed before the payment was sent. A
 * bulk dispatch gives the balance and label slot it counted for the order back; any other failure may have
 * paid, so its share stays counted and the next order is deferred rather than risking a second debit. A
 * refused checkout (`isCheckoutRefused`) is not in this set either: the dispatch reads the wallet again and
 * counts what SuperFrete reports, and keeps the share counted when that read fails.
 */
const NOTHING_BOUGHT = new WeakSet<object>();

function nothingBought<T>(err: T): T {
  if (typeof err === 'object' && err !== null) NOTHING_BOUGHT.add(err);
  return err;
}

export type ShipmentEventSource = 'WEBHOOK' | 'POLL' | 'MANUAL' | 'SYSTEM';

/** A carrier event to map/apply — a webhook's event name and `data`, or a synthetic poll-derived one (`data.status` only, no `name`). */
export interface CarrierEvent {
  name?: string | null;
  data: {
    status?: string | null;
    tracking?: string | null;
    tracking_url?: string | null;
    posted_at?: string | null;
    delivered_at?: string | null;
    canceled_at?: string | null;
    expired_at?: string | null;
    [key: string]: unknown;
  };
}

export interface AppendShipmentEventInput {
  shipmentId: string;
  source: ShipmentEventSource;
  superfreteEvent?: string | null;
  rawCode?: string | null;
  payloadJson?: unknown;
  occurredAt?: string | Date | null;
  dedupeKey: string;
}

export interface ReconcileResult {
  checked: number;
  changed: number;
}

/** `order.<name>` (webhook) → `ShipmentStatus`; also matches a bare poll-derived `status` (e.g. `posted`). */
const EVENT_STATUS_MAP: Record<string, string> = {
  released: 'LABEL_PURCHASED',
  generated: 'PRINTED',
  posted: 'POSTED',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
  canceled: 'CANCELLED',
  expired: 'EXPIRED',
  undelivered: 'UNDELIVERED',
  returned: 'RETURNED',
};

/** Ordered happy-path ranks — anything not listed here (a side state, or an unmapped value) is compared as "no rank". */
const HAPPY_PATH_RANK: Record<string, number> = {
  DRAFT: 0,
  QUOTE_LOCKED: 1,
  LABEL_PURCHASED: 2,
  PRINTED: 3,
  POSTED: 4,
  IN_TRANSIT: 5,
  OUT_FOR_DELIVERY: 6,
  DELIVERED: 7,
};

/** Always writable regardless of the shipment's current happy-path rank — never move the order, always flag an exception. */
const SIDE_STATUSES = new Set(['CANCELLED', 'EXPIRED', 'UNDELIVERED', 'RETURNED']);

/** No longer worth polling — `reconcileOpenShipments` skips these. */
const TERMINAL_SHIPMENT_STATUSES = new Set(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED']);

/** Statuses whose label may be printed (`PRINTED` because SuperFrete can generate the label by itself). */
const PRINTABLE_SHIPMENT_STATUSES = new Set<string>(['LABEL_PURCHASED', 'PRINTED']);

const RECONCILE_CONCURRENCY = 5;

/** SuperFrete states that mean a paid label exists, so a recorded dispatch can track it (manual-fulfilment D4). */
const RECORDABLE_SUPERFRETE_STATUSES = new Set(['LABEL_PURCHASED', 'PRINTED', 'POSTED', 'DELIVERED']);

function resolveMappedStatus(event: CarrierEvent): string | null {
  const raw = event.name ? event.name.replace(/^order\./, '') : (event.data.status ?? '');
  return EVENT_STATUS_MAP[raw.toLowerCase()] ?? null;
}

/**
 * `UNDELIVERED` is not final: the carrier tries again, so the parcel can still be delivered, returned or
 * cancelled. Nothing else follows it (no happy-path step, no expiry, no second undelivered).
 */
const AFTER_UNDELIVERED = new Set(['DELIVERED', 'RETURNED', 'CANCELLED']);

/** Monotonic: a side status is always writable (but after `UNDELIVERED`, see above); a happy-path status only if it ranks strictly past the current one. */
function shouldWriteStatus(current: string, next: string): boolean {
  if (current === 'UNDELIVERED') return AFTER_UNDELIVERED.has(next);
  // A parcel that is over (delivered, returned, cancelled, expired) cannot fail to be delivered or expire.
  if (TERMINAL_SHIPMENT_STATUSES.has(current) && (next === 'UNDELIVERED' || next === 'EXPIRED')) return false;
  if (SIDE_STATUSES.has(next)) return true;
  const currentRank = HAPPY_PATH_RANK[current];
  const nextRank = HAPPY_PATH_RANK[next];
  if (currentRank === undefined || nextRank === undefined) return false;
  return nextRank > currentRank;
}

/** `sha256(superfreteOrderId:event:timestamp:rawCode)` — see design D1. */
export function buildShipmentEventDedupeKey(input: {
  superfreteOrderId: string;
  event: string;
  timestamp?: string | null;
  rawCode?: string | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(`${input.superfreteOrderId}:${input.event}:${input.timestamp ?? ''}:${input.rawCode ?? ''}`)
    .digest('hex');
}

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
    const activeBoxes = await getActivePackagingOptions();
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
   * Claims the shipment row for a packaging edit, inside `tx`: one UPDATE that only matches a shipment
   * still open and with no label of its own, and that clears the confirmation. The row lock it takes
   * lasts until the transaction ends, so a dispatch linking a label at the same time either goes first
   * (nothing matches, 409) or waits and then finds the confirmation gone (`buyLabel`).
   */
  private static async claimForPackaging(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    shipmentId: string,
    set: Record<string, unknown>,
  ): Promise<void> {
    const claimed = await tx.orm.public.Shipment
      .where({ id: shipmentId })
      .where((s) => and(s.superfreteOrderId.isNull(), s.status.in([...OPEN_STATUS_LIST])))
      .updateAll({ ...set, updatedAt: new Date() });
    if (claimed.length > 0) return;
    const current = await tx.orm.public.Shipment.where({ id: shipmentId }).first();
    if (!current) throw new NotFoundError('Envio não encontrado.');
    throw new ConflictError(
      current.superfreteOrderId
        ? 'A etiqueta deste envio já foi enviada à SuperFrete: a embalagem não pode mais mudar.'
        : 'Este envio já foi despachado: a embalagem não pode mais mudar.',
    );
  }

  /**
   * Reassigns a package to a catalog box (taking its dims and weight) or accepts a manual override, and
   * clears the shipment's packaging confirmation, in one transaction that first claims the shipment
   * (see `claimForPackaging`): "Packaging review before dispatch" (design D8).
   */
  static async updatePackage(
    shipmentId: string,
    packageId: string,
    input:
      | { packagingOptionId: string }
      | { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number },
  ) {
    const pkg = await db.orm.public.ShipmentPackage.where({ id: packageId }).first();
    if (!pkg || pkg.shipmentId !== shipmentId) throw new NotFoundError('Pacote não encontrado.');

    let patch: { packagingOptionId: string | null; weightGrams: number; heightMm: number; widthMm: number; lengthMm: number };
    if ('packagingOptionId' in input) {
      const option = await db.orm.public.PackagingOption.where({ id: input.packagingOptionId }).first();
      if (!option) throw new NotFoundError('Opção de embalagem não encontrada.');

      const contents = (pkg.contentsJson as Array<{ productId: string; quantity: number }> | null) ?? [];
      const products = await Promise.all(contents.map((c) => db.orm.public.Product.where({ id: c.productId }).first()));
      const itemsWeight = contents.reduce((sum, c, i) => sum + (products[i]?.weightGrams ?? 0) * c.quantity, 0);
      const [lengthMm, widthMm, heightMm] = [option.innerHeightMm, option.innerWidthMm, option.innerLengthMm].sort((a, b) => b - a);
      patch = {
        packagingOptionId: option.id,
        weightGrams: Math.max(itemsWeight + option.emptyWeightGrams, CORREIOS_BOUNDS.minKg * 1000),
        heightMm,
        widthMm,
        lengthMm,
      };
    } else {
      patch = { packagingOptionId: null, ...input };
    }

    return db.transaction(async (tx) => {
      await this.claimForPackaging(tx, shipmentId, { packagingConfirmedAt: null, packagingConfirmedByUserId: null });
      const updated = await tx.orm.public.ShipmentPackage.where({ id: packageId, shipmentId }).update(patch);
      if (!updated) throw new NotFoundError('Pacote não encontrado.');
      return updated;
    });
  }

  /**
   * Records that an admin reviewed the packages, only while the shipment is open and has no label:
   * what `dispatch` requires before it calls SuperFrete (design D8).
   */
  static async confirmPackaging(shipmentId: string, userId: string) {
    await db.transaction(async (tx) => {
      await this.claimForPackaging(tx, shipmentId, { packagingConfirmedAt: new Date(), packagingConfirmedByUserId: userId });
    });
    const confirmed = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    if (!confirmed) throw new NotFoundError('Envio não encontrado.');
    return confirmed;
  }

  /**
   * The "Despachar" bulk action. Per shipment whose `status` is `DRAFT` or
   * `QUOTE_LOCKED`: requires every item's batch `ACTIVE` (else
   * `PRE_SALE_ITEM_PENDING`), re-validates the freight quote, checks the
   * wallet balance and label headroom against one shared `getUser()` call
   * for the whole batch (else `WALLET_LOW_BALANCE`/`LABEL_CAP_REACHED`),
   * requires an `AUTHORIZED` NF-e (else `NFE_EMISSION_FAILED`), then buys the
   * label. Paying never changes the status: the shipment waits for
   * SuperFrete's confirmation (webhook or poll). One already waiting, or past
   * `DRAFT`/`QUOTE_LOCKED`, is a no-op — repeat calls never buy a second label. Per-shipment failures never abort the
   * batch. See `shipment-fulfilment` spec "Dispatch buys the label under
   * preflight guards".
   */
  static async dispatch(requestedIds: string[], opts: { actorUserId: string }): Promise<DispatchResult[]> {
    // One result and one purchase per shipment, whatever the caller listed twice.
    const shipmentIds = [...new Set(requestedIds)];
    if (shipmentIds.length === 0) return [];

    try {
      await assertConfigured();
    } catch (configErr) {
      recordHandledFailure('shipment.service', 'dispatch batch config check', configErr);
      const results: DispatchResult[] = [];
      const { message, actionUrl } = dispatchResultMessage('STORE_CONFIG_INCOMPLETE');
      for (const shipmentId of shipmentIds) {
        const task = await AdminTaskService.raise('STORE_CONFIG_INCOMPLETE', {
          shipmentId,
          title: 'Configuração da loja incompleta impede o despacho',
        });
        results.push({ shipmentId, ok: false, error: 'STORE_CONFIG_INCOMPLETE', message, actionUrl, taskId: task.id });
      }
      return results;
    }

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
        const { message, actionUrl } = dispatchResultMessage('NOT_FOUND');
        results.push({ shipmentId, ok: false, error: 'NOT_FOUND', message, actionUrl });
        continue;
      }

      if (!OPEN_SHIPMENT_STATUSES.has(shipment.status)) {
        results.push({ shipmentId, ok: true });
        continue;
      }
      if (isAwaitingConfirmation(shipment)) {
        results.push({ shipmentId, ok: true, awaitingConfirmation: true });
        continue;
      }

      const order = await db.orm.public.Order
        .where({ id: shipment.orderId })
        .include('orderItems', (items) => items.include('batch'))
        .include('shippingQuote')
        .first();
      if (!order) {
        const { message, actionUrl } = dispatchResultMessage('ORDER_NOT_FOUND');
        results.push({ shipmentId, ok: false, error: 'ORDER_NOT_FOUND', message, actionUrl });
        continue;
      }

      const orderItems = (order.orderItems ?? []) as Array<Record<string, unknown>>;
      const unlaunched = findUnlaunchedItem(orderItems, new Date());
      if (unlaunched) {
        const task = await AdminTaskService.raise('PRE_SALE_ITEM_PENDING', {
          orderId: order.id as string,
          shipmentId: shipment.id as string,
          title: 'Item em pré-venda impede o despacho',
          detail: `Produto ${unlaunched.productId} ainda não está ativo.`,
        });
        const { message, actionUrl } = dispatchResultMessage('PRE_SALE_ITEM_PENDING', {
          detail: `Produto ${unlaunched.productId} ainda não está ativo.`,
          unlaunchedProductId: unlaunched.productId as string,
        });
        results.push({ shipmentId, ok: false, error: 'PRE_SALE_ITEM_PENDING', message, actionUrl, taskId: task.id });
        continue;
      }

      await ShippingQuoteService.relock(order.id as string).catch((relockErr: unknown) => {
        recordHandledFailure('shipment.service', `shipment ${shipmentId} quote relock`, relockErr);
      });

      eligible.push({ shipment, order });
    }

    if (eligible.length === 0) return results;

    let user: { balance: number; limits: { shipmentsAvailable: number } };
    try {
      user = await SuperFreteService.getUser();
    } catch (walletErr) {
      recordHandledFailure('shipment.service', 'dispatch batch wallet check', walletErr);
      const detail = adminFailureText(walletErr);
      const { message, actionUrl } = dispatchResultMessage('SHIPMENT_EXCEPTION', { detail });
      for (const { shipment, order } of eligible) {
        const task = await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: order.id as string,
          shipmentId: shipment.id as string,
          title: 'Falha ao consultar a carteira SuperFrete',
          detail,
        });
        results.push({ shipmentId: shipment.id as string, ok: false, error: 'SHIPMENT_EXCEPTION', message, actionUrl, taskId: task.id });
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
        const { message, actionUrl } = dispatchResultMessage('LABEL_CAP_REACHED');
        results.push({ shipmentId, ok: false, error: 'LABEL_CAP_REACHED', message, actionUrl, taskId: task.id });
        continue;
      }
      if (remainingBalance < estimatedCost) {
        const task = await AdminTaskService.raise('WALLET_LOW_BALANCE', {
          orderId: order.id as string,
          shipmentId,
          title: 'Saldo insuficiente na carteira SuperFrete',
          detail: `Saldo disponível: R$ ${remainingBalance.toFixed(2)}; custo estimado: R$ ${estimatedCost.toFixed(2)}.`,
        });
        const { message, actionUrl } = dispatchResultMessage('WALLET_LOW_BALANCE', {
          balance: remainingBalance,
          cost: estimatedCost,
        });
        results.push({ shipmentId, ok: false, error: 'WALLET_LOW_BALANCE', message, actionUrl, taskId: task.id });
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
        const { message, actionUrl } = dispatchResultMessage('NFE_EMISSION_FAILED');
        results.push({ shipmentId, ok: false, error: 'NFE_EMISSION_FAILED', message, actionUrl, taskId: task.id });
        continue;
      }

      if (!shipment.packagingConfirmedAt) {
        const task = await AdminTaskService.raise('PACKAGING_NOT_CONFIRMED', {
          orderId: order.id as string,
          shipmentId,
          title: 'Embalagem não confirmada — despacho bloqueado',
        });
        const { message, actionUrl } = dispatchResultMessage('PACKAGING_NOT_CONFIRMED');
        results.push({ shipmentId, ok: false, error: 'PACKAGING_NOT_CONFIRMED', message, actionUrl, taskId: task.id });
        continue;
      }

      // A manual NF-e is checked again before any label is bought: a stored key with a wrong check digit would be
      // refused by the carrier or the tax authority after the money is spent. Provider/test documents pass untouched.
      if (fiscalDocument.source === 'MANUAL' && !isValidChaveDv(fiscalDocument.chave)) {
        const detail = INVALID_CHAVE_SENTENCE;
        const task = await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: order.id as string,
          shipmentId,
          fiscalDocumentId: fiscalDocument.id,
          title: 'NF-e manual com chave inválida — despacho bloqueado',
          detail,
        });
        const { message, actionUrl } = dispatchResultMessage('SHIPMENT_EXCEPTION', { detail });
        results.push({ shipmentId, ok: false, error: 'SHIPMENT_EXCEPTION', message, actionUrl, taskId: task.id });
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
        // `superfreteOrderId === null` means another dispatch linked its own label and pays it: this one bought
        // nothing, but the winner spends the same wallet, so the share stays counted.
        results.push({
          shipmentId,
          ok: true,
          trackingCode: outcome.trackingCode,
          awaitingConfirmation: outcome.awaitingConfirmation,
        });

        if (getTier() === 'dev' && outcome.superfreteOrderId) {
          scheduleDevShipmentSimulation({
            shipmentId,
            superfreteOrderId: outcome.superfreteOrderId,
            orderId: order.id as string,
            trackingCode: outcome.trackingCode,
          });
        }
      } catch (err) {
        if (typeof err === 'object' && err !== null && NOTHING_BOUGHT.has(err)) {
          remainingBalance += estimatedCost;
          remainingLabels += 1;
        } else if (isCheckoutRefused(err)) {
          // The refusal does not say whether the wallet was left untouched: the next orders are counted from what
          // SuperFrete reports now. A timed-out payment may not be in it yet: SuperFrete itself then refuses without
          // balance. When it cannot be read, the share stays counted and the next order is deferred.
          try {
            const fresh = await SuperFreteService.getUser();
            remainingBalance = fresh.balance;
            remainingLabels = fresh.limits.shipmentsAvailable;
          } catch (readErr) {
            logError('shipment.service', `Could not read the SuperFrete wallet after it refused the payment of shipment ${shipmentId}`, readErr);
          }
        }
        if (err instanceof ConflictError && err.code === 'PACKAGING_CHANGED') {
          const task = await AdminTaskService.raise('PACKAGING_NOT_CONFIRMED', {
            orderId: order.id as string,
            shipmentId,
            title: 'Embalagem alterada durante o despacho: confirme de novo',
          });
          const { message, actionUrl } = dispatchResultMessage('PACKAGING_NOT_CONFIRMED');
          results.push({ shipmentId, ok: false, error: 'PACKAGING_NOT_CONFIRMED', message, actionUrl, taskId: task.id });
          continue;
        }
        recordHandledFailure('shipment.service', `shipment ${shipmentId} label purchase`, err);
        // A failure that is not marked "nothing bought" came after the payment was sent: the label may be paid.
        const mayHavePaid = !(typeof err === 'object' && err !== null && NOTHING_BOUGHT.has(err));
        const text = adminFailureText(err);
        const detail = mayHavePaid && text === ADMIN_FAILURE_SENTENCES.generic ? ADMIN_FAILURE_SENTENCES.unconfirmed : text;
        const task = await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: order.id as string,
          shipmentId,
          title: 'Falha ao comprar etiqueta na SuperFrete',
          detail,
        });
        const { message, actionUrl } = dispatchResultMessage('SHIPMENT_EXCEPTION', { detail });
        results.push({ shipmentId, ok: false, error: 'SHIPMENT_EXCEPTION', message, actionUrl, taskId: task.id });
      }
    }

    void opts;
    return results;
  }

  /**
   * `/cart`, links the label to the shipment, then pays it exactly once.
   * `superfreteOrderId` is null when a concurrent dispatch had already linked its own label.
   */
  private static async buyLabel(
    shipment: Record<string, unknown>,
    order: Record<string, unknown>,
    fiscalDocument: { id: string; chave: string; numero?: string | null },
    dispatchIdempotencyKey: string,
  ): Promise<{ trackingCode: string | null; superfreteOrderId: string | null; awaitingConfirmation: boolean }> {
    const stage = { paymentSent: false, contested: false };
    try {
      return await this.buyLabelSteps(shipment, order, fiscalDocument, dispatchIdempotencyKey, stage);
    } catch (err) {
      // Only a failure before the payment was sent surely debited nothing, and not one that lost the shipment
      // to a change this dispatch cannot see into (another dispatch may be paying for it).
      if (!stage.paymentSent && !stage.contested) nothingBought(err);
      throw err;
    }
  }

  private static async buyLabelSteps(
    shipment: Record<string, unknown>,
    order: Record<string, unknown>,
    fiscalDocument: { id: string; chave: string; numero?: string | null },
    dispatchIdempotencyKey: string,
    stage: { paymentSent: boolean; contested: boolean },
  ): Promise<{ trackingCode: string | null; superfreteOrderId: string | null; awaitingConfirmation: boolean }> {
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
    // A package packed before the box catalog fitted (flat-rule quote) has no dimensions: the admin must
    // choose the box on the shipment first (fix-carrier-min-dimensions).
    if (packages.some((pkg) => !pkg.lengthMm || !pkg.widthMm || !pkg.heightMm)) {
      throw new ValidationError('Este envio está sem medidas de caixa. Escolha a caixa no envio antes de comprar a etiqueta.');
    }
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
      tagUrl: `${publicAppUrl()}/admin/orders/${order.id}`,
    });

    // Linked before the payment, and only while nothing else is: of two dispatches racing on one
    // shipment a single one pays, and a payment whose answer is lost still leaves its label linked.
    // The label was made from the packages the admin confirmed, so it is only linked while that very
    // confirmation stands: an edit or a new confirmation since `dispatch` read it (see `claimForPackaging`)
    // means the cart was built from packages that are no longer the reviewed ones.
    const confirmedAt = shipment.packagingConfirmedAt as string;
    const reserved = await db.orm.public.Shipment
      .where({ id: shipment.id as string, status: shipment.status as ShipmentStatus })
      .where((s) => and(s.superfreteOrderId.isNull(), s.packagingConfirmedAt.eq(confirmedAt)))
      .updateAll({
        superfreteOrderId: cart.orderId,
        price: cart.price.toFixed(2),
        fiscalDocumentId: fiscalDocument.id,
        dispatchIdempotencyKey,
        updatedAt: new Date(),
      });
    if (reserved.length === 0) {
      const current = await db.orm.public.Shipment.where({ id: shipment.id as string }).first();
      if (!current?.superfreteOrderId) {
        if (current && current.packagingConfirmedAt !== confirmedAt) {
          throw new ConflictError('A embalagem mudou durante o despacho. Confirme a embalagem de novo.', 'PACKAGING_CHANGED');
        }
        stage.contested = true;
        throw new ConflictError('O envio mudou durante o despacho. Recarregue a página.');
      }
      return { trackingCode: current.trackingCode, superfreteOrderId: null, awaitingConfirmation: isAwaitingConfirmation(current) };
    }

    let checkoutResult: SuperFreteCheckoutResult | undefined;
    stage.paymentSent = true;
    try {
      [checkoutResult] = await SuperFreteService.checkout([cart.orderId]);
    } catch (err) {
      // A refused checkout frees the label so the shipment can be dispatched again, but its balance stays
      // counted in a bulk dispatch: the refusal does not prove the wallet was left untouched. Failing to
      // free the label must not hide why the payment failed.
      if (isCheckoutRefused(err)) {
        await this.releaseLabel(shipment.id as string, cart.orderId).catch((releaseErr: unknown) => {
          logError('shipment.service', `releaseLabel failed for shipment ${shipment.id} after SuperFrete refused order ${cart.orderId}`, releaseErr);
        });
      }
      throw err;
    }

    // The status is SuperFrete's to confirm (webhook or poll), so it is never written here.
    const updated = await db.orm.public.Shipment.where({ id: shipment.id as string }).update({
      ...(checkoutResult?.trackingCode ? { trackingCode: checkoutResult.trackingCode } : {}),
      ...(checkoutResult?.trackingUrl ? { trackingUrl: checkoutResult.trackingUrl } : {}),
      ...(checkoutResult?.labelUrl ? { labelUrl: checkoutResult.labelUrl } : {}),
      updatedAt: new Date(),
    });
    if (!updated) throw new InfrastructureError('Falha ao atualizar envio após compra da etiqueta.');

    return {
      trackingCode: checkoutResult?.trackingCode ?? null,
      superfreteOrderId: cart.orderId,
      awaitingConfirmation: OPEN_SHIPMENT_STATUSES.has(updated.status),
    };
  }

  /** Unlinks a label that was not paid, so the shipment can be dispatched again; a no-op once the shipment moved on. */
  private static async releaseLabel(shipmentId: string, superfreteOrderId: string): Promise<boolean> {
    for (const status of OPEN_STATUS_LIST) {
      const released = await db.orm.public.Shipment.where({ id: shipmentId, superfreteOrderId, status }).updateAll({
        superfreteOrderId: null,
        fiscalDocumentId: null,
        dispatchIdempotencyKey: null,
        trackingCode: null,
        trackingUrl: null,
        labelUrl: null,
        updatedAt: new Date(),
      });
      if (released.length > 0) return true;
    }
    return false;
  }

  /**
   * `/tag/print` for `LABEL_PURCHASED` shipments, moving each to `PRINTED`. SuperFrete may generate the label by
   * itself (`order.generated` moves the shipment to `PRINTED` with no file), so a `PRINTED` one with a label is
   * printable too: it stays `PRINTED`. POSTED and later are never printed.
   */
  static async printLabels(shipmentIds: string[]): Promise<PrintResult[]> {
    const results: PrintResult[] = [];

    for (const shipmentId of shipmentIds) {
      const shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      if (!shipment || !PRINTABLE_SHIPMENT_STATUSES.has(shipment.status) || !shipment.superfreteOrderId) {
        const { message, actionUrl } = dispatchResultMessage('NOT_PRINTABLE');
        results.push({ shipmentId, ok: false, error: 'NOT_PRINTABLE', message, actionUrl });
        continue;
      }

      try {
        const printed = await SuperFreteService.printTag([shipment.superfreteOrderId]);
        const label = { id: shipmentId, superfreteOrderId: shipment.superfreteOrderId };
        const stored = await db.orm.public.Shipment.where(label).updateAll({ labelUrl: printed.url, updatedAt: new Date() });
        if (stored.length === 0) throw new InfrastructureError('Falha ao atualizar envio após impressão da etiqueta.');
        // A webhook may have moved it past PRINTED while SuperFrete generated the PDF; a PRINTED one is never rewritten.
        await this.claimStatus(shipment, shipment.superfreteOrderId, 'PRINTED', { status: 'PRINTED', updatedAt: new Date() });
        results.push({ shipmentId, ok: true, labelUrl: printed.url });
      } catch (printErr) {
        recordHandledFailure('shipment.service', `shipment ${shipmentId} label print`, printErr);
        const { message, actionUrl } = dispatchResultMessage('PRINT_FAILED');
        results.push({ shipmentId, ok: false, error: 'PRINT_FAILED', message, actionUrl });
      }
    }

    return results;
  }

  /**
   * "Despachei por fora" (`manual-fulfilment` D4): records a dispatch done
   * outside the system — a label bought in the SuperFrete panel/app (given its
   * SuperFrete order id, validated with `getOrderInfo`) or another carrier
   * (carrier + tracking code). Requires an authorized NF-e and a shipment with
   * no label yet. Marks the shipment `POSTED` and moves the order to `SHIPPED`
   * through `SEPARATING` as the admin; `advanceStatus(SHIPPED)` sends the
   * buyer's shipped email, so nothing is sent here. Each transition is the
   * atomically guarded admin advance, so a carrier `order.posted` arriving
   * afterwards is a no-op (the shipment is already `POSTED`, the order
   * already `SHIPPED`).
   */
  static async recordExternalDispatch(
    orderId: string,
    input: { superfreteOrderId: string } | { carrier: string; trackingCode: string },
    opts: { actorUserId: string },
  ) {
    const order = await db.orm.public.Order
      .where({ id: orderId })
      .include('orderItems', (items) => items.include('batch'))
      .first();
    if (!order) throw new NotFoundError('Pedido não encontrado.');
    if (order.status !== 'PAYMENT_APPROVED' && order.status !== 'SEPARATING') {
      throw new ConflictError('Só um pedido pago e ainda não enviado pode ter o despacho registrado.');
    }
    // Same launch rule as dispatch: nothing leaves before every item's batch has launched.
    const unlaunched = findUnlaunchedItem((order.orderItems ?? []) as Array<Record<string, unknown>>, new Date());
    if (unlaunched) {
      throw new ConflictError('Este pedido tem item em pré-venda ainda não lançado. O despacho só pode ser registrado depois do lançamento.');
    }

    const fiscalDocument = await FiscalService.getActiveDocument(orderId);
    if (fiscalDocument?.status !== 'AUTHORIZED' || !fiscalDocument.chave) {
      throw new ConflictError('Emita ou anexe a NF-e antes de registrar o despacho: nada é enviado sem nota fiscal.');
    }

    const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
    if (!shipment) throw new ConflictError('O pedido não tem envio. Use "Reprocessar" para criar o rascunho de envio.');
    if (!OPEN_SHIPMENT_STATUSES.has(shipment.status) || shipment.superfreteOrderId) {
      throw new ConflictError('Este envio já tem etiqueta: o rastreio da SuperFrete atualiza o pedido sozinho.');
    }

    const postedAt = new Date();
    const updates: Record<string, unknown> = { status: 'POSTED', postedAt, updatedAt: new Date() };
    if ('superfreteOrderId' in input) {
      const superfreteOrderId = input.superfreteOrderId.trim();
      const linked = await db.orm.public.Shipment.where({ superfreteOrderId }).first();
      if (linked) throw new ConflictError('Este pedido da SuperFrete já está ligado a outro envio.');

      const info = await SuperFreteService.getOrderInfo(superfreteOrderId).catch((err: unknown) => {
        if (err instanceof ExternalServiceError && err.code === 'SUPERFRETE_NOT_FOUND') {
          throw new ValidationError(`A SuperFrete não encontrou o pedido ${superfreteOrderId}. Confira o identificador.`);
        }
        throw err;
      });
      const mapped = EVENT_STATUS_MAP[info.status.toLowerCase()];
      if (!mapped || !RECORDABLE_SUPERFRETE_STATUSES.has(mapped)) {
        throw new ValidationError(`Esse pedido da SuperFrete não tem etiqueta paga (status: ${info.status}).`);
      }
      updates.superfreteOrderId = superfreteOrderId;
      if (info.trackingCode) updates.trackingCode = info.trackingCode;
    } else {
      const carrier = input.carrier.trim();
      const trackingCode = input.trackingCode.trim();
      if (!carrier || !trackingCode) throw new ValidationError('Informe a transportadora e o código de rastreio.');
      updates.carrier = carrier;
      updates.trackingCode = trackingCode;
    }

    // The shipment is written first: advanceStatus(SHIPPED) fires the shipped
    // email, which reads its tracking code. If a status step fails (a
    // concurrent change), the shipment is put back so the admin can retry.
    // The write claims the shipment: it only applies while the shipment still
    // has the status read above, so of two dispatches racing on one order only
    // one gets past here, and the loser never reaches the put-back below (which
    // would erase the winner's tracking). `updateAll`, not `update`: the ORM's
    // `update()` finds the row first and then updates it by id alone, so the
    // status filter wouldn't guard anything; `updateAll` keeps it in the UPDATE.
    const claimed = await db.orm.public.Shipment
      .where({ id: shipment.id, status: shipment.status })
      .where((s) => s.superfreteOrderId.isNull())
      .updateAll(updates);
    if (claimed.length === 0) {
      throw new ConflictError('O despacho deste pedido acabou de ser registrado ou o envio mudou. Recarregue a página.');
    }
    try {
      if (order.status === 'PAYMENT_APPROVED') {
        await OrderService.advanceStatus(orderId, 'SEPARATING', opts);
      }
      await OrderService.advanceStatus(orderId, 'SHIPPED', opts);
    } catch (err) {
      await db.orm.public.Shipment.where({ id: shipment.id }).update({
        status: shipment.status,
        postedAt: shipment.postedAt ?? null,
        superfreteOrderId: shipment.superfreteOrderId ?? null,
        trackingCode: shipment.trackingCode ?? null,
        carrier: shipment.carrier ?? null,
        updatedAt: new Date(),
      });
      throw err;
    }
    await db.orm.public.Order.where({ id: orderId }).update({ postedAt, updatedAt: new Date() });
    return { ...shipment, ...updates };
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

  /**
   * Append-only, deduped ingestion — `INSERT ... ON CONFLICT (dedupeKey) DO
   * NOTHING` semantics via check-then-create (mirrors `StoreConfig`'s
   * singleton-seed race handling): a concurrent duplicate delivery's `create`
   * loses the unique-constraint race and is treated the same as the
   * check-first duplicate. `applied` tells a duplicate whose processing finished (the row carries its
   * `normalizedStatus`) from one whose processing crashed after the insert, which the caller applies
   * again (`applyCarrierEvent` with `retry`). See spec "The SuperFrete webhook is verified and
   * idempotent".
   */
  static async appendEvent(input: AppendShipmentEventInput): Promise<{ id: string; duplicate: boolean; applied: boolean }> {
    const existing = await db.orm.public.ShipmentEvent.where({ dedupeKey: input.dedupeKey }).first();
    if (existing) return { id: existing.id, duplicate: true, applied: existing.normalizedStatus != null };

    try {
      const created = await db.orm.public.ShipmentEvent.create({
        id: crypto.randomUUID(),
        shipmentId: input.shipmentId,
        source: input.source,
        superfreteEvent: input.superfreteEvent ?? null,
        rawCode: input.rawCode ?? null,
        payloadJson: toJson(input.payloadJson),
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : null,
        receivedAt: new Date(),
        dedupeKey: input.dedupeKey,
        createdAt: new Date(),
      });
      return { id: created.id, duplicate: false, applied: false };
    } catch {
      const row = await db.orm.public.ShipmentEvent.where({ dedupeKey: input.dedupeKey }).first();
      if (row) return { id: row.id, duplicate: true, applied: row.normalizedStatus != null };
      throw new InfrastructureError('Falha ao registrar evento de rastreio.');
    }
  }

  /**
   * The shipment a carrier event is about: by the label's SuperFrete id, else by our order id, but
   * only while the shipment has no label of its own — an event of another label of the same order
   * must never touch it. A label event that arrives before the dispatch persisted the label links
   * it here, so a paid label is never lost; a side status (cancelled, expired) of an unlinked label
   * says nothing about this shipment and is refused.
   */
  static async findForCarrierEvent(event: { name: string; superfreteOrderId: string; orderId: string | null }) {
    const linked = await db.orm.public.Shipment.where({ superfreteOrderId: event.superfreteOrderId }).first();
    if (linked || !event.orderId) return linked;

    const shipment = await db.orm.public.Shipment.where({ orderId: event.orderId, type: 'ORIGINAL' }).first();
    if (!shipment) return null;
    // A concurrent event linked this very label between the two reads: it is this shipment's.
    if (shipment.superfreteOrderId === event.superfreteOrderId) return shipment;
    if (shipment.superfreteOrderId) return null;

    const mapped = resolveMappedStatus({ name: event.name, data: {} });
    if (!mapped) return shipment;
    if (SIDE_STATUSES.has(mapped)) return null;

    // Only a shipment still waiting for its label can adopt one by tag; the status check is part of the
    // same UPDATE that links it, so a shipment that moved on meanwhile adopts nothing.
    if (!OPEN_SHIPMENT_STATUSES.has(shipment.status)) {
      logWarn('shipment.service', `Carrier event ignored: SuperFrete order ${event.superfreteOrderId} is not linked and shipment ${shipment.id} is ${shipment.status}, no longer waiting for a label`);
      return null;
    }
    const claimed = await db.orm.public.Shipment
      .where({ id: shipment.id })
      .where((s) => and(s.superfreteOrderId.isNull(), s.status.in([...OPEN_STATUS_LIST])))
      .updateAll({ superfreteOrderId: event.superfreteOrderId, updatedAt: new Date() });
    if (claimed.length > 0) return claimed[0] ?? null;

    // It moved between the read and the write: the event counts only if it is now linked to this label.
    return db.orm.public.Shipment.where({ superfreteOrderId: event.superfreteOrderId }).first();
  }

  /**
   * Writes `updates` only while the shipment still has the label and status the decision was made on, and
   * decides again when it moved meanwhile, so concurrent events never push a shipment backwards.
   * `updateAll` keeps the status in the UPDATE's filter (see `recordExternalDispatch`).
   *
   * Returns whether it wrote, and the status the shipment had when the attempt ended (`next` once written):
   * the caller decides what a retry still owes from that, not from the status it read before the attempt.
   * A retried side status never writes over another side status or DELIVERED (it cannot tell what moved
   * since the first attempt), and does not rewrite a status that is already its own.
   */
  private static async claimStatus(
    shipment: { id: string; status: ShipmentStatus },
    superfreteOrderId: string,
    next: string,
    updates: Record<string, unknown>,
    opts: { retry?: boolean } = {},
  ): Promise<{ claimed: boolean; status: ShipmentStatus; linked: boolean }> {
    let current: ShipmentStatus = shipment.status;
    const writable = (from: string) => {
      // From UNDELIVERED a retry may still land on DELIVERED, RETURNED or CANCELLED (`shouldWriteStatus`).
      const settled = from === 'DELIVERED' || (SIDE_STATUSES.has(from) && from !== 'UNDELIVERED');
      if (opts.retry && SIDE_STATUSES.has(next) && settled) return false;
      return shouldWriteStatus(from, next);
    };
    while (writable(current)) {
      const claimed = await db.orm.public.Shipment
        .where({ id: shipment.id, superfreteOrderId, status: current })
        .updateAll(updates);
      if (claimed.length > 0) return { claimed: true, status: next as ShipmentStatus, linked: true };
      const fresh = await db.orm.public.Shipment.where({ id: shipment.id }).first();
      if (!fresh) throw new NotFoundError('Envio não encontrado.');
      current = fresh.status;
      // Unlinked from this label meanwhile (`releaseLabel`): its events no longer apply.
      if (fresh.superfreteOrderId !== superfreteOrderId) return { claimed: false, status: current, linked: false };
    }
    return { claimed: false, status: current, linked: true };
  }

  /** Moves an order to DELIVERED and sends the delivery e-mails, only when that is a real change. */
  private static async advanceToDelivered(orderId: string): Promise<boolean> {
    const { changed } = await OrderService.advanceOrderSystem(orderId, 'DELIVERED');
    if (!changed) return false;
    sendDeliveredEmail(orderId).catch((err) => logError('shipment.service', `sendDeliveredEmail failed for order ${orderId}`, err));
    sendAdminOrderDeliveredEmail(orderId).catch((err) => logError('shipment.service', `sendAdminOrderDeliveredEmail failed for order ${orderId}`, err));
    return true;
  }

  /**
   * Stores the tracking code and URL an event carries, whatever its status: never an empty value over
   * a stored one, and only while the shipment still has the event's own label (a released label's late
   * event writes nothing). The UPDATE itself only matches a row whose value really differs, so a
   * repeated poll or event leaves `updatedAt` alone: it is the clock of the unpaid-label window and of
   * the cron's staleness sweep.
   */
  static async saveCarrierTracking(shipmentId: string, event: CarrierEvent): Promise<void> {
    const labelId = typeof event.data.id === 'string' ? event.data.id : null;
    const trackingCode = event.data.tracking?.trim();
    const trackingUrl = event.data.tracking_url?.trim();
    if (!labelId || (!trackingCode && !trackingUrl)) return;
    await db.orm.public.Shipment
      .where({ id: shipmentId, superfreteOrderId: labelId })
      .where((s) => {
        const differs = [
          ...(trackingCode ? [or(s.trackingCode.isNull(), s.trackingCode.neq(trackingCode))] : []),
          ...(trackingUrl ? [or(s.trackingUrl.isNull(), s.trackingUrl.neq(trackingUrl))] : []),
        ];
        return differs.length === 1 ? differs[0]! : or(...differs);
      })
      .updateAll({
        ...(trackingCode ? { trackingCode } : {}),
        ...(trackingUrl ? { trackingUrl } : {}),
        updatedAt: new Date(),
      });
  }

  /**
   * The event's label is not the one the shipment holds. Usually it belongs to another label and is
   * ignored. But when the shipment has no label and is still open, it was released between the lookup
   * that matched the event and this read (`releaseLabel`) while the label proved paid: the event adopts
   * the label again, as it would have at the lookup. If that fails while the shipment is still open and
   * unlabelled, the event is not applied and a retriable error makes the provider deliver it again; an
   * event for a genuinely different label, or one that says nothing about a shipment without a label
   * (unmapped, side status), is ignored. Returns the shipment to apply the event to, or null to ignore it.
   */
  private static async adoptReleasedLabel(
    shipment: { id: string; orderId: string; status: string; superfreteOrderId: string | null },
    label: string,
    event: CarrierEvent,
  ) {
    const mapped = resolveMappedStatus(event);
    const waiting = !shipment.superfreteOrderId && OPEN_SHIPMENT_STATUSES.has(shipment.status);
    if (!waiting || !mapped || SIDE_STATUSES.has(mapped)) {
      logWarn('shipment.service', `Carrier event ignored: SuperFrete order ${label} is not the label of shipment ${shipment.id}`);
      return null;
    }

    const found = await this.findForCarrierEvent({ name: event.name ?? event.data.status ?? '', superfreteOrderId: label, orderId: shipment.orderId });
    if (found && found.id === shipment.id && found.superfreteOrderId === label) return found;

    const now = await db.orm.public.Shipment.where({ id: shipment.id }).first();
    if (now && !now.superfreteOrderId && OPEN_SHIPMENT_STATUSES.has(now.status)) {
      throw new ServiceUnavailableError('A etiqueta do envio mudou durante o processamento do evento; o provedor deve reenviá-lo.', { code: 'SHIPMENT_LABEL_RELEASED' });
    }
    logWarn('shipment.service', `Carrier event ignored: SuperFrete order ${label} is not the label of shipment ${shipment.id}`);
    return null;
  }

  /**
   * Maps a carrier event to `ShipmentStatus` and applies it monotonically
   * (never backwards — see spec "Carrier events map monotonically to
   * shipment status"). `POSTED` sets `postedAt` and advances the order to
   * `SHIPPED`; `DELIVERED` advances it to `DELIVERED` — both as actor
   * `system` via `OrderService.advanceOrderSystem`. A side status
   * (`CANCELLED`/`EXPIRED`/`UNDELIVERED`/`RETURNED`) flags the shipment and
   * raises an operator task instead. Records the resolved `normalizedStatus`
   * and (when the order was actually advanced) `orderStatusApplied` back onto
   * the already-inserted `ShipmentEvent` row (`eventId`).
   */
  static async applyCarrierEvent(
    shipmentId: string,
    eventId: string,
    event: CarrierEvent,
    opts: { retry?: boolean; source?: ShipmentEventSource } = {},
  ): Promise<void> {
    let shipment = await db.orm.public.Shipment.where({ id: shipmentId }).first();
    if (!shipment) throw new NotFoundError('Envio não encontrado.');

    // Only the label the shipment holds can move it: an event of a released, replaced or unlinked label
    // says nothing about this shipment, and is not recorded as applied.
    const label = typeof event.data.id === 'string' && event.data.id ? event.data.id : null;
    if (!label) {
      logWarn('shipment.service', `Carrier event ignored: it carries no SuperFrete order, so it is not the label of shipment ${shipmentId}`);
      return;
    }
    if (label !== shipment.superfreteOrderId) {
      const adopted = await this.adoptReleasedLabel(shipment, label, event);
      if (!adopted) return;
      shipment = adopted;
    }

    await this.saveCarrierTracking(shipment.id, event);

    const mapped = resolveMappedStatus(event);
    if (!mapped) return;

    let orderStatusApplied: string | null = null;

    const isSideStatus = SIDE_STATUSES.has(mapped);
    /** Everything derived from the shipment is rebuilt from the one a claim is attempted on. */
    const updatesFor = (current: { status: string; postedAt?: unknown; deliveredAt?: unknown }) => {
      const updates: Record<string, unknown> = { status: mapped, updatedAt: new Date() };
      if (mapped === 'POSTED') {
        updates.postedAt = event.data.posted_at ? new Date(event.data.posted_at) : (current.postedAt ?? new Date());
      } else if (mapped === 'DELIVERED') {
        updates.deliveredAt = event.data.delivered_at ? new Date(event.data.delivered_at) : (current.deliveredAt ?? new Date());
      } else if (mapped === 'CANCELLED') {
        updates.canceledAt = event.data.canceled_at ? new Date(event.data.canceled_at) : new Date();
      } else if (mapped === 'EXPIRED') {
        updates.expiredAt = event.data.expired_at ? new Date(event.data.expired_at) : new Date();
      }
      if (isSideStatus) updates.exceptionFlaggedAt = new Date();
      else if (OPEN_SHIPMENT_STATUSES.has(current.status)) updates.generatedAt = new Date();
      return updates;
    };

    // A retry of an event whose first processing crashed may find the status already written: its
    // order steps and task still run (`advanceOrderSystem`, the task and the e-mails only act on a real
    // change). What it owes is decided from the status the shipment has AFTER the claim attempt, because
    // another event can move it between the read above and the write.
    let updates = updatesFor(shipment);
    let claim = await this.claimStatus(shipment, label, mapped, updates, opts);
    if (!claim.linked) {
      // Released from this label between the read and the claim (`releaseLabel`): the label may have proved
      // paid, so the event goes through the same adoption as one that met the release at the read, and the
      // claim is tried once more. A second miss while the shipment is still open and unlabelled is
      // retriable like any other: the provider delivers the event again.
      const fresh = await db.orm.public.Shipment.where({ id: shipmentId }).first();
      if (!fresh) throw new NotFoundError('Envio não encontrado.');
      const readopted = fresh.superfreteOrderId === label ? fresh : await this.adoptReleasedLabel(fresh, label, event);
      if (!readopted) return;
      shipment = readopted;
      await this.saveCarrierTracking(shipment.id, event);
      updates = updatesFor(shipment);
      claim = await this.claimStatus(shipment, label, mapped, updates, opts);
      if (!claim.linked) {
        const again = await db.orm.public.Shipment.where({ id: shipmentId }).first();
        if (again && !again.superfreteOrderId && OPEN_SHIPMENT_STATUSES.has(again.status)) {
          throw new ServiceUnavailableError('A etiqueta do envio mudou durante o processamento do evento; o provedor deve reenviá-lo.', { code: 'SHIPMENT_LABEL_RELEASED' });
        }
        // It holds another label (or moved on) now: the event says nothing about this shipment.
        logWarn('shipment.service', `Carrier event ignored: shipment ${shipmentId} was released from SuperFrete order ${label} while it was applied`);
        return;
      }
    }
    const { claimed, status: statusNow } = claim;
    // An undelivered shipment keeps its status for a repeated undelivered or an expiry, and still owes the task.
    const stillUndelivered = statusNow === 'UNDELIVERED' && (mapped === 'UNDELIVERED' || mapped === 'EXPIRED');
    // Only a webhook is a new report: the poll reads the same current state again and again, and says nothing new.
    const fromWebhook = opts.source === 'WEBHOOK';
    // An undelivered report for a shipment already cancelled or expired: the status stays, the carrier's report is not lost.
    const lateUndelivered = fromWebhook && mapped === 'UNDELIVERED' && (statusNow === 'CANCELLED' || statusNow === 'EXPIRED');
    const alreadyPast = Boolean(opts.retry && !claimed && (isSideStatus
      ? statusNow === mapped || stillUndelivered || lateUndelivered
      : statusNow === mapped || (HAPPY_PATH_RANK[statusNow] ?? -1) >= (HAPPY_PATH_RANK[mapped] ?? Infinity)));
    // A genuinely new webhook report on a shipment that is already undelivered (or cancelled, or expired): the flag
    // is set under the label and status it was decided on, and only that write raises the task, so a concurrent
    // change raises nothing.
    const reportedAgain = fromWebhook && !opts.retry && !claimed && (stillUndelivered || lateUndelivered)
      && (await db.orm.public.Shipment
        .where({ id: shipment.id, superfreteOrderId: label, status: statusNow })
        .updateAll({ exceptionFlaggedAt: new Date(), updatedAt: new Date() })).length > 0;
    if (claimed || alreadyPast || reportedAgain) {
      if (isSideStatus) {
        await AdminTaskService.raise(mapped === 'RETURNED' ? 'SHIPMENT_RETURNED' : 'SHIPMENT_EXCEPTION', {
          orderId: shipment.orderId,
          shipmentId,
          title: mapped === 'RETURNED'
            ? 'Envio devolvido pela transportadora'
            : 'Exceção reportada pela transportadora no rastreio',
          detail: event.name ?? event.data.status ?? undefined,
        });
      } else if (mapped === 'POSTED') {
        await db.orm.public.Order.where({ id: shipment.orderId }).update({
          postedAt: updates.postedAt as Date,
          updatedAt: new Date(),
        });
        const { changed } = await OrderService.advanceOrderSystem(shipment.orderId, 'SHIPPED');
        // A retry that finds the shipment already delivered must not announce a shipment that is over.
        const delivered = alreadyPast && statusNow === 'DELIVERED';
        if (changed) {
          orderStatusApplied = 'SHIPPED';
          if (!delivered) {
            sendShippedEmail(shipment.orderId).catch((err) => {
              logError('shipment.service', `sendShippedEmail failed for order ${shipment.orderId}`, err);
            });
            sendAdminOrderShippedEmail(shipment.orderId).catch((err) => {
              logError('shipment.service', `sendAdminOrderShippedEmail failed for order ${shipment.orderId}`, err);
            });
          }
        }
        if (delivered) await this.advanceToDelivered(shipment.orderId);
      } else if (mapped === 'DELIVERED') {
        if (await this.advanceToDelivered(shipment.orderId)) orderStatusApplied = 'DELIVERED';
      }
    }

    // A retry that changed nothing must not erase the step its first attempt stored.
    await db.orm.public.ShipmentEvent.where({ id: eventId }).update({
      normalizedStatus: mapped,
      ...(opts.retry && orderStatusApplied === null ? {} : { orderStatusApplied }),
    } as Record<string, unknown>);
  }

  /**
   * Best-effort polling safety net for missed webhooks (design D4). Scoped to
   * `orderIds`' `ORIGINAL` shipments when given (the lazy-on-read path — see
   * `OrderService.getForUser`/`listForUser` and the admin order reads);
   * sweeps every non-terminal shipment otherwise (the cron path, already
   * pre-filtered by the caller into the `orderIds` it passes). Never throws —
   * a per-shipment SuperFrete failure is logged and skipped, like
   * `PaymentExpiryService.reconcileMany`.
   */
  static async reconcileOpenShipments(orderIds?: readonly string[]): Promise<ReconcileResult> {
    let shipments: Array<Record<string, unknown>>;
    if (orderIds !== undefined) {
      if (orderIds.length === 0) return { checked: 0, changed: 0 };
      const rows = await Promise.all(
        [...new Set(orderIds)].map((orderId) =>
          db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).all(),
        ),
      );
      shipments = rows.flat();
    } else {
      shipments = await db.orm.public.Shipment.all();
    }

    const openShipments = shipments.filter(
      (s) => !TERMINAL_SHIPMENT_STATUSES.has(s.status as string) && s.superfreteOrderId,
    );
    if (openShipments.length === 0) return { checked: 0, changed: 0 };

    let changed = 0;
    let next = 0;
    async function worker() {
      while (true) {
        const i = next++;
        if (i >= openShipments.length) return;
        const shipment = openShipments[i]!;
        try {
          if (await ShipmentService.reconcileOne(shipment)) changed++;
        } catch (err) {
          logError('ShipmentService', `reconcile failed for shipment ${shipment.id}`, err);
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(RECONCILE_CONCURRENCY, openShipments.length) }, () => worker()),
    );

    return { checked: openShipments.length, changed };
  }

  /** Unlinks a label that stayed unconfirmed, and tells the admin to dispatch again. Whether the shipment moved is the return value. */
  private static async releaseUnpaidLabel(shipment: Record<string, unknown>, superfreteOrderId: string, detail: string): Promise<boolean> {
    if (!(await this.releaseLabel(shipment.id as string, superfreteOrderId))) return false;
    // "Dispatch again" must not replace what is already known better: an open task that the label proved paid, or a
    // shipment that holds a label again. A task or a link made between this check and the raise is not seen (D24).
    const paidTask = await db.orm.public.AdminTask
      .where({ type: 'SHIPMENT_EXCEPTION', shipmentId: shipment.id as string, title: paidLabelTaskTitle(superfreteOrderId), status: 'OPEN' })
      .first();
    if (paidTask) return true;
    const relinked = await db.orm.public.Shipment.where({ id: shipment.id as string }).first();
    if (relinked?.superfreteOrderId) return true;
    await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
      orderId: shipment.orderId as string,
      shipmentId: shipment.id as string,
      title: 'Etiqueta não paga na SuperFrete: despache de novo',
      detail,
    });
    return true;
  }

  /**
   * Tells the admin, in plain words, that SuperFrete does not recognise an unpaid label this shipment holds. One task
   * per shipment and label (the order id is in the title): none while one is open (`raise` coalesces) and none again
   * once the admin resolved or dismissed it, so the sweep does not reopen it every time it polls. A later, different
   * label of the same shipment is a new case and raises its own.
   */
  private static async raiseUnrecognisedLabelTask(shipment: Record<string, unknown>, superfreteOrderId: string): Promise<void> {
    const title = `A SuperFrete não reconheceu a etiqueta ${superfreteOrderId} deste envio`;
    const settled = await db.orm.public.AdminTask
      .where({ type: 'SHIPMENT_EXCEPTION', shipmentId: shipment.id as string, title })
      .first();
    if (settled) return;
    // `raise` rewrites the open task of a shipment: another one that is open now says something else, and is not
    // overwritten. The sweep raises this one on a later pass, once that task is closed.
    const otherOpen = await db.orm.public.AdminTask
      .where({ type: 'SHIPMENT_EXCEPTION', shipmentId: shipment.id as string, status: 'OPEN' })
      .first();
    if (otherOpen) return;
    await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
      orderId: shipment.orderId as string,
      shipmentId: shipment.id as string,
      title,
      detail: `Confira o painel da SuperFrete pelo pedido ${superfreteOrderId} antes de fazer qualquer coisa: se a etiqueta aparecer lá, ela pode já estar paga e despachar de novo duplica o custo.`,
    });
  }

  /** Polls one shipment's current SuperFrete status and feeds it through `applyCarrierEvent` (`source POLL`). Returns whether the shipment's status actually moved. */
  private static async reconcileOne(shipment: Record<string, unknown>): Promise<boolean> {
    const superfreteOrderId = shipment.superfreteOrderId as string;
    const waitedPastUnpaidWindow = OPEN_SHIPMENT_STATUSES.has(shipment.status as string)
      && Date.now() - new Date(shipment.updatedAt as string | Date).getTime() > UNPAID_LABEL_AFTER_MS;

    let info: Awaited<ReturnType<typeof SuperFreteService.getOrderInfo>>;
    try {
      info = await SuperFreteService.getOrderInfo(superfreteOrderId);
    } catch (err) {
      // A label SuperFrete no longer knows, still unconfirmed past the window, will never be: it can be bought again.
      const unknown = err instanceof ExternalServiceError && err.code === 'SUPERFRETE_NOT_FOUND';
      if (!unknown && waitedPastUnpaidWindow && err instanceof ExternalServiceError && err.provider?.status === 404) {
        // A 404 whose body is not the known "order not found" one: the label is NOT released (it may be paid),
        // but every sweep would fail on it silently, so the admin is told once to look at the SuperFrete panel.
        await this.raiseUnrecognisedLabelTask(shipment, superfreteOrderId).catch((taskErr: unknown) => {
          logError('shipment.service', `Could not raise the task for the label ${superfreteOrderId} SuperFrete does not recognise (shipment ${shipment.id})`, taskErr);
        });
      }
      if (!unknown || !waitedPastUnpaidWindow) throw err;
      return this.releaseUnpaidLabel(
        shipment,
        superfreteOrderId,
        'Confira o painel da SuperFrete antes de despachar de novo: se a etiqueta aparecer lá, ela já foi paga e pagar outra duplica o custo.',
      );
    }

    if (info.status.toLowerCase() === 'pending' && waitedPastUnpaidWindow) {
      return this.releaseUnpaidLabel(shipment, superfreteOrderId, `A SuperFrete ainda informa o pedido ${superfreteOrderId} como pendente.`);
    }

    const rawFields = info.raw as Record<string, unknown> | undefined;
    const rawUpdatedAt = rawFields?.updated_at as string | undefined;

    const dedupeKey = buildShipmentEventDedupeKey({
      superfreteOrderId,
      event: info.status,
      timestamp: rawUpdatedAt ?? null,
    });

    const trackingUrl = typeof rawFields?.tracking_url === 'string' ? rawFields.tracking_url : null;
    const carrierEvent: CarrierEvent = {
      data: { id: superfreteOrderId, status: info.status, tracking: info.trackingCode, tracking_url: trackingUrl },
    };

    const { id: eventId, duplicate, applied } = await this.appendEvent({
      shipmentId: shipment.id as string,
      source: 'POLL',
      rawCode: info.status,
      payloadJson: info.raw,
      dedupeKey,
    });
    // The code is saved even for a status already applied: SuperFrete may add it later without a new status.
    await this.saveCarrierTracking(shipment.id as string, carrierEvent);
    if (duplicate && applied) return false;

    const before = shipment.status as string;
    try {
      await this.applyCarrierEvent(shipment.id as string, eventId, carrierEvent, { retry: duplicate, source: 'POLL' });
    } catch (err) {
      // The label proved paid but the shipment lost it meanwhile: later sweeps skip a shipment with no label,
      // so nothing would ever tell the admin. `raise` updates an open task of the same shipment in place, so this
      // replaces what `releaseUnpaidLabel` told them ("despache de novo"), which is now wrong.
      if (err instanceof ServiceUnavailableError && err.code === 'SHIPMENT_LABEL_RELEASED') {
        await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
          orderId: shipment.orderId as string,
          shipmentId: shipment.id as string,
          title: paidLabelTaskTitle(superfreteOrderId),
          detail: 'Não despache de novo: pagar outra etiqueta duplica o custo. Confira o painel da SuperFrete. Se a encomenda já foi postada com essa etiqueta, use "Despachei por fora" na página do pedido, em "Etiqueta da SuperFrete", com o ID dela.',
        }).catch((taskErr: unknown) => {
          logError('shipment.service', `Could not raise the task for the paid label ${superfreteOrderId} that left shipment ${shipment.id}`, taskErr);
        });
      }
      throw err;
    }
    const after = await db.orm.public.Shipment.where({ id: shipment.id as string }).first();
    return (after?.status as string | undefined) !== before;
  }
}
