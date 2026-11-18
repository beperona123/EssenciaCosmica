import type { SaleState } from './storefront-product.service';

/**
 * Browse order of the storefront listing (`storefront-live-data` "Browse order of the product
 * listing"): available before unavailable, units sold descending, name ascending in pt-BR
 * (case and accents ignored), then id ascending. Pure: the service feeds it the sales map.
 */
export interface BrowseKey {
  id: string;
  name: string;
  saleState: SaleState;
}

const nameCollator = new Intl.Collator('pt-BR', { sensitivity: 'base' });

/** `saleState` is the existing availability definition; it is never recomputed here. */
function isAvailable(state: SaleState): boolean {
  return state === 'AVAILABLE' || state === 'PRE_SALE';
}

export function compareBrowse(a: BrowseKey, b: BrowseKey, unitsA: number, unitsB: number): number {
  const availability = Number(isAvailable(b.saleState)) - Number(isAvailable(a.saleState));
  if (availability !== 0) return availability;
  if (unitsA !== unitsB) return unitsB - unitsA;
  const byName = nameCollator.compare(a.name, b.name);
  if (byName !== 0) return byName;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Returns a new array in browse order; `unitsSold` holds paid units per product id (absent = 0). */
export function sortBrowse<T extends BrowseKey>(items: readonly T[], unitsSold: ReadonlyMap<string, number>): T[] {
  return [...items].sort((a, b) => compareBrowse(a, b, unitsSold.get(a.id) ?? 0, unitsSold.get(b.id) ?? 0));
}
