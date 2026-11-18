import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { sellabilityGaps, sellabilityMessage, mediaCompleteness } from '@/lib/products/sellability';

/**
 * product-media-required-to-sell: a batch may become sellable (`PRE_SALE` or
 * `ACTIVE`) only for a product with complete media and its fiscal fields.
 * Throws a `ConflictError` whose message lists what is missing, in pt-BR.
 */
export async function assertProductSellable(productId: string): Promise<void> {
  const product = await db.orm.public.Product.where({ id: productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');
  const media = await db.orm.public.ProductMedia.where({ productId }).all();
  const gaps = sellabilityGaps({
    media,
    ncm: product.ncm,
    cfop: product.cfop,
    originCode: product.originCode,
  });
  if (gaps.length > 0) throw new ConflictError(sellabilityMessage(gaps), 'PRODUCT_NOT_SELLABLE');
}

/**
 * Refuses deleting a media row when the product has a sellable batch and the
 * deletion would leave its media incomplete.
 */
export async function assertMediaDeletionKeepsSellable(productId: string, mediaId: string): Promise<void> {
  const batches = await db.orm.public.Batch.where({ productId }).all();
  if (!batches.some((b) => b.status === 'ACTIVE' || b.status === 'PRE_SALE')) return;
  const media = await db.orm.public.ProductMedia.where({ productId }).all();
  const { missing } = mediaCompleteness(media.filter((m) => m.id !== mediaId));
  if (missing.length > 0) {
    throw new ConflictError(
      `Este produto está à venda; sem esta mídia faltaria ${missing.join(' e ')}. Adicione outra antes de excluir.`,
      'PRODUCT_MEDIA_REQUIRED',
    );
  }
}

/**
 * Launch readiness (product-media-required-to-sell): some product is on sale
 * (a `PRE_SALE` or `ACTIVE` batch) with complete media and fiscal fields.
 */
export async function hasSellableProductWithCompleteData(): Promise<boolean> {
  const batches = await db.orm.public.Batch.all();
  const productIds = [...new Set(batches.filter((b) => b.status === 'ACTIVE' || b.status === 'PRE_SALE').map((b) => b.productId))];
  for (const productId of productIds) {
    const product = await db.orm.public.Product.where({ id: productId }).first();
    if (!product) continue;
    const media = await db.orm.public.ProductMedia.where({ productId }).all();
    const gaps = sellabilityGaps({ media, ncm: product.ncm, cfop: product.cfop, originCode: product.originCode });
    if (gaps.length === 0) return true;
  }
  return false;
}
