import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ReservationService } from '@/services/cart/reservation.service';
import { resolveSellableBatch } from '@/services/orders/resolveBatch';
import { testCategoryId } from './fixtures/category';

/**
 * fix-sold-out-batch-still-sells (U-08): "Marcar como Esgotado" moves a batch to
 * SOLD_OUT and leaves its stock as it was. Before the fix both reads below
 * succeeded (the resolver kept SOLD_OUT batches; the grant read only the stock).
 * Test gap: fixtures always paired SOLD_OUT with 0 units.
 */
async function soldOutBatchWithStock(): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: `Esgotado com estoque ${productId.slice(0, 6)}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Lua',
    description: 'x',
    ingredients: 'x',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'x',
    aromaNotesJson: [{ name: 'Lavanda', description: 'x' }],
    ritualPrePhrase: 'x',
    ritualPhrase: 'x',
    ritualComplementaryText: 'x',
    precautions: 'x',
    compositionInci: 'x',
    price: '80',
    stock: 10,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  // What the admin PATCH ("Marcar como Esgotado") does: status only.
  await db.orm.public.Batch.where({ id: batchId }).update({ status: 'SOLD_OUT' });
  return { productId, batchId };
}

describe('a batch marked sold out with units left', () => {
  it('is not resolved for quote or order', async () => {
    const { productId } = await soldOutBatchWithStock();
    await expect(resolveSellableBatch(productId)).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
  });

  it('takes no hold, even when asked by batch id (a cart, a second tab, a direct API call)', async () => {
    const { batchId } = await soldOutBatchWithStock();
    const grant = await ReservationService.grant(crypto.randomUUID(), null, batchId, 2);
    expect(grant).toEqual({ granted: 0, requested: 2, expiresAt: null, limitReached: false });
  });
});
