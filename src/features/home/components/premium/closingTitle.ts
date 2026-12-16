import type { SaleState } from '@/services/products/storefront-product.service';

export function closingTitle(saleState: SaleState | null): string {
  if (saleState === 'AVAILABLE') return 'Lote atual';
  if (saleState === 'PRE_SALE') return 'Pré-venda';
  return 'Próximo lote';
}
