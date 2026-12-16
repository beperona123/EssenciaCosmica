import type { SaleState } from './storefront-product.service';

// Ordenação do catálogo: disponíveis primeiro, unidades vendidas desc, nome pt-BR asc (sem acento/caixa) e id asc
export interface BrowseKey {
  id: string;
  name: string;
  saleState: SaleState;
}

const nameCollator = new Intl.Collator('pt-BR', { sensitivity: 'base' });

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

export function sortBrowse<T extends BrowseKey>(items: readonly T[], unitsSold: ReadonlyMap<string, number>): T[] {
  return [...items].sort((a, b) => compareBrowse(a, b, unitsSold.get(a.id) ?? 0, unitsSold.get(b.id) ?? 0));
}
