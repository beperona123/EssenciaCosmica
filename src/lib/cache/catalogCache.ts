import { invalidateTagsServerFree } from './serverFreeInvalidate';

type InvalidationListener = (
  productIds?: string | readonly (string | undefined | null)[] | (string | undefined | null)[]
) => void;

const invalidationListeners = new Set<InvalidationListener>();

export function onCatalogInvalidate(listener: InvalidationListener): () => void {
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

/**
 * Invalidates the Next.js cache and coordinates multi-instance invalidation for the catalog.
 * Always invalidates the 'catalog' tag.
 * When product ID(s) are supplied, also invalidates 'product:<id>' for each ID.
 */
export async function invalidateCatalog(
  productIds?: string | readonly (string | undefined | null)[] | (string | undefined | null)[]
): Promise<void> {
  for (const listener of invalidationListeners) {
    listener(productIds);
  }
  const tags: string[] = ['catalog'];
  if (productIds) {
    const list = Array.isArray(productIds) ? productIds : [productIds];
    for (const id of list) {
      if (id && typeof id === 'string' && id.trim().length > 0) {
        tags.push(`product:${id.trim()}`);
      }
    }
  }
  const uniqueTags = Array.from(new Set(tags));
  const { invalidateTags } = await import('./tags');
  await invalidateTags(uniqueTags);
}

/**
 * Server-free invalidation for external scripts and E2E fixtures that write to the DB out-of-process.
 */
export async function invalidateCatalogServerFree(
  productIds?: string | readonly (string | undefined | null)[] | (string | undefined | null)[]
): Promise<void> {
  for (const listener of invalidationListeners) {
    listener(productIds);
  }
  const tags: string[] = ['catalog'];
  if (productIds) {
    const list = Array.isArray(productIds) ? productIds : [productIds];
    for (const id of list) {
      if (id && typeof id === 'string' && id.trim().length > 0) {
        tags.push(`product:${id.trim()}`);
      }
    }
  }
  const uniqueTags = Array.from(new Set(tags));
  await invalidateTagsServerFree(uniqueTags);
}
