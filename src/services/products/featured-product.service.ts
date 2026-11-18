import { listStorefrontProducts, type SaleState } from './storefront-product.service';

export interface FeaturedProduct {
  id: string;
  name: string;
  saleState: SaleState;
  availableQuantity: number | null;
}

/**
 * The home hero's product (home-featured-product-hero H1/H2): the sellable
 * product (available before pre-sale), or the single product when nothing is
 * sellable. Read from the cached catalog listing (tag `CATALOG`), so the hero
 * shows the same remaining units as the catalog and the product page.
 */
export async function getFeaturedProduct(): Promise<FeaturedProduct | null> {
  const products = await listStorefrontProducts();
  const chosen =
    products.find((p) => p.saleState === 'AVAILABLE') ??
    products.find((p) => p.saleState === 'PRE_SALE') ??
    (products.length === 1 ? products[0] : undefined);
  if (!chosen) return null;
  return {
    id: chosen.id,
    name: chosen.name,
    saleState: chosen.saleState,
    availableQuantity: chosen.availableQuantity,
  };
}
