import { isBatchLaunched, findUnlaunchedItem, type LaunchableBatch } from './unlaunchedItem';
import { pickActiveFiscalDocument, type PendingNfeDocLike } from '@/services/fiscal/pending-nfe';

/**
 * The single "Pronto para despachar" rule, shared by the `readyToDispatch` and
 * `presale` filters of the admin order list (`presale-dispatch-worklist`). It
 * mirrors the `shipment-fulfilment` "ready-to-dispatch queue" requirement and
 * the dispatch preflight in `ShipmentService.dispatch` (launch rule via
 * `isBatchLaunched`, active `AUTHORIZED` NF-e with a `chave`).
 * `packagingConfirmedAt` is deliberately NOT part of it (an unreviewed
 * packaging still lists so the admin can open it); the list reports it apart.
 */
export const PAID_UNSHIPPED_STATUSES: readonly string[] = ['PAYMENT_APPROVED', 'SEPARATING'];

export interface ReadinessInput {
  order: { status: string; manualHandlingRequired?: boolean | null };
  shipment: { status: string; superfreteOrderId?: string | null } | null | undefined;
  quote: { lockedAt?: unknown; isEstimated?: boolean | null } | null | undefined;
  fiscalDocuments: ReadonlyArray<PendingNfeDocLike & { chave?: string | null }>;
  items: ReadonlyArray<{ batch?: unknown }>;
  now: Date;
}

export function isReadyToDispatch({ order, shipment, quote, fiscalDocuments, items, now }: ReadinessInput): boolean {
  if (!PAID_UNSHIPPED_STATUSES.includes(order.status) || order.manualHandlingRequired) return false;
  // A linked draft already has its label, waiting for SuperFrete's confirmation.
  if (!shipment || shipment.status !== 'DRAFT' || shipment.superfreteOrderId) return false;
  if (!quote || !quote.lockedAt || quote.isEstimated) return false;
  const active = pickActiveFiscalDocument(fiscalDocuments) as (PendingNfeDocLike & { chave?: string | null }) | null;
  if (!active || active.status !== 'AUTHORIZED' || !active.chave) return false;
  if (items.length === 0 || findUnlaunchedItem([...items], now)) return false;
  return true;
}

/** A batch "sold in pre-sale": `PRE_SALE` now, or it carries a `launchDate` (it launched or sold out since). */
export function isPresaleBatch(batch: LaunchableBatch | null | undefined): boolean {
  if (!batch) return false;
  return batch.status === 'PRE_SALE' || batch.launchDate != null;
}

export interface PresaleSummary {
  products: string[];
  launchDate: string | null;
  launched: boolean;
}

/** Summary of an order's pre-sale items, or `null` when it has none. */
export function summarizePresale(
  items: ReadonlyArray<{ batch?: unknown; product?: { name?: string } | null }>,
  now: Date,
): PresaleSummary | null {
  const presale = items.filter((i) => isPresaleBatch(i.batch as LaunchableBatch | null | undefined));
  if (presale.length === 0) return null;
  const products = [...new Set(presale.map((i) => i.product?.name ?? 'Produto'))];
  const dates = presale
    .map((i) => (i.batch as LaunchableBatch).launchDate)
    .filter((d): d is Date | string => d != null)
    .map((d) => new Date(d));
  const latest = dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
  return {
    products,
    launchDate: latest ? latest.toISOString() : null,
    launched: presale.every((i) => isBatchLaunched(i.batch as LaunchableBatch, now)),
  };
}
