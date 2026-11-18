import { listStorefrontProducts, type SaleState } from './storefront-product.service';

export interface FeaturedProduct {
  id: string;
  slug: string;
  name: string;
  saleState: SaleState;
  availableQuantity: number | null;
}

/**
 * The home hero's product (home-featured-product-hero H1/H2, `home-hero`): the
 * first of `featuredSlugs` that is in the storefront catalog, in any sale state
 * (a sold-out or pre-sale product is still linked; the stock line says why),
 * or `null` when none is, so the hero leads to the catalog. Read from the
 * cached catalog listing (tag `CATALOG`), so the hero shows the same remaining
 * units as the catalog and the product page.
 */
export async function getFeaturedProduct(featuredSlugs: readonly string[]): Promise<FeaturedProduct | null> {
  const products = await listStorefrontProducts();
  for (const slug of featuredSlugs) {
    const chosen = products.find((p) => p.slug === slug);
    if (chosen) {
      return {
        id: chosen.id,
        slug: chosen.slug,
        name: chosen.name,
        saleState: chosen.saleState,
        availableQuantity: chosen.availableQuantity,
      };
    }
  }
  return null;
}
