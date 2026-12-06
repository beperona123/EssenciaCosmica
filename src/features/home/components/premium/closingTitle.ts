import type { SaleState } from '@/services/products/storefront-product.service';

/** The closing section's title follows the featured product's current batch (its sale state). */
export function closingTitle(saleState: SaleState | null): string {
  if (saleState === 'AVAILABLE') return 'Lote atual';
  if (saleState === 'PRE_SALE') return 'Pré-venda';
  return 'Próximo lote';
}
