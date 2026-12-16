import type { CartItem } from '@/store/useCartStore';
import { formatPrice } from './freight';

export interface QuotedLine {
  productId: string;
  unitPrice: number;
}

export interface PriceChange {
  productId: string;
  name: string;
  from: number;
  to: number;
}

const cents = (value: number) => Math.round(value * 100);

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

export function quotedUnitPrices(lines: QuotedLine[] | null | undefined): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const line of lines ?? []) prices[line.productId] = line.unitPrice;
  return prices;
}

export function priceChangeMessage(change: PriceChange): string {
  return `O preço de ${change.name} mudou de ${formatPrice(change.from)} para ${formatPrice(change.to)} desde que você o adicionou.`;
}
