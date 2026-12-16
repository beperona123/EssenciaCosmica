import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

// Impede excluir o último produto quando a loja já foi lançada para nunca deixar o catálogo vazio
export async function deleteProduct(id: string): Promise<void> {
  const existing = await db.orm.public.Product.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Produto não encontrado.');
  }

  const config = await getStoreConfig();
  if (config.isLaunched) {
    const products = await db.orm.public.Product.all();
    if (products.length <= 1) {
      throw new ConflictError(
        'Não é possível excluir o único produto de uma loja lançada.',
        'LAST_PRODUCT_LAUNCHED',
      );
    }
  }

  // Batch e OrderItem usam FK Restrict; retorna 409 legível antes de bater no erro de FK (500)
  const [batch, orderItem] = await Promise.all([
    db.orm.public.Batch.where({ productId: id }).first(),
    db.orm.public.OrderItem.where({ productId: id }).first(),
  ]);
  if (batch || orderItem) {
    throw new ConflictError('Este produto já tem lotes ou pedidos e não pode ser excluído.', 'PRODUCT_HAS_HISTORY');
  }

  await db.orm.public.Product.where({ id }).delete();
  await invalidateCatalog(id);
}
