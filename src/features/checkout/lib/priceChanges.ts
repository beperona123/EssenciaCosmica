import type { CartItem } from '@/store/useCartStore';
import { formatPrice } from './freight';

/** One line of a server quote: the unit price the server will charge for it. */
export interface QuotedLine {
  productId: string;
  unitPrice: number;
}

export interface PriceChange {
  productId: string;
  name: string;
  /** The price the line was added to the cart at. */
  from: number;
  /** The unit price the latest quote charges. */
  to: number;
}

const cents = (value: number) => Math.round(value * 100);

/**
 * Cart lines whose quoted unit price is no longer the price they were added
 * at (a pre-sale batch launched, a price was edited). Without a quote there
 * is nothing to compare.
 */
export function priceChanges(items: CartItem[], lines: QuotedLine[] | null | undefined): PriceChange[] {
  if (!lines) return [];
  const quoted = quotedUnitPrices(lines);
  const changes: PriceChange[] = [];
  for (const item of items) {
    const to = quoted[item.productId];
    if (to === undefined || cents(to) === cents(item.price)) continue;
    changes.push({ productId: item.productId, name: item.name, from: item.price, to });
  }
  return changes;
}

/** Unit price per product from a quote's lines, for display. */
export function quotedUnitPrices(lines: QuotedLine[] | null | undefined): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const line of lines ?? []) prices[line.productId] = line.unitPrice;
  return prices;
}

export function priceChangeMessage(change: PriceChange): string {
  return `O preço de ${change.name} mudou de ${formatPrice(change.from)} para ${formatPrice(change.to)} desde que você o adicionou.`;
}
