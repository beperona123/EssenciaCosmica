import type { AromaNote, SaleState } from '../hooks/useProducts';

/** The fields of a storefront product the search reads. */
export interface SearchableProduct {
  id: string;
  name: string;
  category: string;
  aromaNotesJson: AromaNote[];
  saleState: SaleState;
}

/** Lower-case, accent-free, punctuation-free, single-spaced text, so "ÓLEO, essencial!" equals "oleo essencial". */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Lower is better.
const TIER_EQUALS = 0;
const TIER_STARTS = 1;
const TIER_CONTAINS = 2;
const TIER_OTHER = 3; // matched through the category, the aroma notes, or words spread over several fields

function isAvailable(state: SaleState): boolean {
  return state === 'AVAILABLE' || state === 'PRE_SALE';
}

function tierOf(nameText: string, tokens: readonly string[]): number {
  if (nameText === tokens.join(' ')) return TIER_EQUALS;
  const nameWords = nameText.split(' ');
  if (tokens.every((token, i) => nameWords[i]?.startsWith(token))) return TIER_STARTS;
  if (tokens.every((token) => nameText.includes(token))) return TIER_CONTAINS;
  return TIER_OTHER;
}

/**
 * Filters and ranks products for a search query. Every query word must appear (as a prefix or any
 * partial) in the name, category or aroma notes. Available products come before unavailable ones;
 * within each group a better name match comes first (equals, starts with, contains, other fields).
 * Equal relevance keeps the incoming order, so pass the products in browse order.
 * An empty query returns the list unchanged.
 */
export function searchProducts<T extends SearchableProduct>(products: readonly T[], query: string): T[] {
  const tokens = normalizeText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [...products];

  const matches: Array<{ product: T; available: boolean; tier: number }> = [];
  for (const product of products) {
    const nameText = normalizeText(product.name);
    const haystack = [
      nameText,
      normalizeText(product.category),
      ...product.aromaNotesJson.flatMap((note) => [normalizeText(note.name), normalizeText(note.description)]),
    ].join(' ');
    if (!tokens.every((token) => haystack.includes(token))) continue;
    matches.push({ product, available: isAvailable(product.saleState), tier: tierOf(nameText, tokens) });
  }

  // Array.prototype.sort is stable: equal keys keep the incoming browse order.
  matches.sort((a, b) => Number(b.available) - Number(a.available) || a.tier - b.tier);
  return matches.map((m) => m.product);
}
