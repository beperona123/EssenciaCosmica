import { db } from '@/prisma/db';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

/**
 * Deletes a product by id with a protective guard when the store has already launched:
 * The last remaining product cannot be deleted once launched, ensuring visitors never
 * experience an empty catalog post-launch.
 */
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

  await db.orm.public.Product.where({ id }).delete();
  await invalidateCatalog(id);
}
