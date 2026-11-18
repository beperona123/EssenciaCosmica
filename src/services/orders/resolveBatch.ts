import { db } from '@/prisma/db';
import { ConflictError } from '@/lib/errors';

/** A `Batch` row shaped for pricing/order creation. */
export interface SellableBatch {
  readonly id: string;
  readonly productId: string;
  readonly availableQuantity: number;
  readonly preSalePrice: number | null;
  readonly regularPrice: number;
  readonly status: string;
}

/**
 * Only `PRE_SALE` and `ACTIVE` batches sell (fix-sold-out-batch-still-sells):
 * "Marcar como Esgotado" moves a batch to `SOLD_OUT` without zeroing its stock,
 * so stock alone cannot tell. An `ACTIVE` batch beats a `PRE_SALE` one.
 */
export const SELLABLE_BATCH_STATUSES: readonly string[] = ['ACTIVE', 'PRE_SALE'];
const STATUS_PRIORITY: Record<string, number> = { ACTIVE: 0, PRE_SALE: 1 };

/**
 * Picks "the" sellable batch for a product: centralises the seed's
 * `status !== 'DRAFT'` heuristic so `cart-stock-reservation` can replace batch
 * selection in this one spot once the cart carries a real `batchId`.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md` (via `priceCart`).
 */
export async function resolveSellableBatch(productId: string): Promise<SellableBatch> {
  // fix-inactive-category-catalog (AD18): an inactive category takes its
  // products off sale everywhere this resolver is used (quote, order, reservation).
  const product = await db.orm.public.Product.where({ id: productId }).include('category').first();
  if (product && (product.category as { isActive?: boolean } | null)?.isActive === false) {
    throw new ConflictError('Este produto não está mais à venda.', 'PRODUCT_UNAVAILABLE');
  }

  const rows = await db.orm.public.Batch.where({ productId }).all();
  const sellable = rows.filter((b) => SELLABLE_BATCH_STATUSES.includes(b.status));

  if (sellable.length === 0) {
    throw new ConflictError(
      `Nenhum lote disponível para o produto ${productId}.`,
      'OUT_OF_STOCK',
    );
  }

  sellable.sort((a, b) => {
    const byStatus = (STATUS_PRIORITY[a.status] ?? 99) - (STATUS_PRIORITY[b.status] ?? 99);
    if (byStatus !== 0) return byStatus;
    const aDate = a.launchDate ? new Date(a.launchDate).getTime() : 0;
    const bDate = b.launchDate ? new Date(b.launchDate).getTime() : 0;
    return bDate - aDate;
  });

  const chosen = sellable[0]!;
  return {
    id: chosen.id,
    productId: chosen.productId,
    availableQuantity: chosen.availableQuantity,
    preSalePrice: chosen.preSalePrice === null || chosen.preSalePrice === undefined
      ? null
      : Number(chosen.preSalePrice),
    regularPrice: Number(chosen.regularPrice),
    status: chosen.status,
  };
}

/**
 * Status-gated unit price for a sellable batch: `PRE_SALE` prices at
 * `preSalePrice` when set (else `regularPrice`); `ACTIVE` always prices at
 * `regularPrice`, even when the batch still carries a non-null `preSalePrice`
 * left over from before it launched. Any other status reaching this point
 * (`SOLD_OUT`) is already an error path upstream in `resolveSellableBatch`.
 *
 * Contract: `specs/customer-order-lifecycle/spec.md`, `specs/checkout-shipping-quote/spec.md`.
 */
export function selectSellablePrice(
  batch: Pick<SellableBatch, 'status' | 'preSalePrice' | 'regularPrice'>,
): number {
  if (batch.status === 'PRE_SALE') {
    return batch.preSalePrice ?? batch.regularPrice;
  }
  return batch.regularPrice;
}
