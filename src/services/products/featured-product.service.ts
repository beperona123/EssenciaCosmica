import { listStorefrontProducts, type SaleState } from './storefront-product.service';

export interface FeaturedProduct {
  id: string;
  slug: string;
  name: string;
  saleState: SaleState;
  availableQuantity: number | null;
}

// Lê do catálogo em cache (tag CATALOG) para o hero exibir o mesmo estoque restante do catálogo e da página do produto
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
