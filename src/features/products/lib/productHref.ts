/**
 * The storefront URL of a product: `/produtos/<slug>`.
 *
 * `slug` is optional because a cart line saved in the browser before slugs
 * existed has none; such a line links by id and `src/proxy.ts` redirects that
 * legacy URL to the slug URL (spec `product-slugs`).
 */
export function productHref(product: { slug?: string | null; id: string }): string {
  return `/produtos/${product.slug || product.id}`;
}
