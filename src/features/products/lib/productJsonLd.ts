import type { SaleState, StorefrontProductDetail } from '@/services/products/storefront-product.service';

const AVAILABILITY: Record<SaleState, string> = {
  AVAILABLE: 'https://schema.org/InStock',
  PRE_SALE: 'https://schema.org/PreOrder',
  OUT_OF_STOCK: 'https://schema.org/OutOfStock',
};

/** schema.org Product for search engines (price, availability). `url` is the canonical page URL. */
export function buildProductJsonLd(product: StorefrontProductDetail, url: string | undefined) {
  const images = product.media.galleryImages.length > 0 ? product.media.galleryImages : [product.media.cardImage].filter((src): src is string => Boolean(src));
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description,
    // Stored media URLs are site-relative; JSON-LD gets no metadataBase, so resolve them against the page URL.
    image: url ? images.map((src) => new URL(src, url).href) : images,
    brand: { '@type': 'Brand', name: 'Essência Cósmica' },
    ...(url ? { url } : {}),
    offers: product.pricing
      ? {
          '@type': 'Offer',
          ...(url ? { url } : {}),
          price: product.pricing.finalPrice.toFixed(2),
          priceCurrency: 'BRL',
          availability: AVAILABILITY[product.saleState],
        }
      : undefined,
  };
}

/** JSON for an inline <script>: `<` is escaped so no value can close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
