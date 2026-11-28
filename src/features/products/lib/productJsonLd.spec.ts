import { buildProductJsonLd, serializeJsonLd } from './productJsonLd';
import type { StorefrontProductDetail } from '@/services/products/storefront-product.service';

const product = (over: Partial<StorefrontProductDetail> = {}) =>
  ({
    name: 'Desejo',
    description: 'Blend',
    saleState: 'AVAILABLE',
    pricing: { basePrice: 120, finalPrice: 99.9, isDiscounted: true },
    media: { cardImage: 'card.jpg', cardHoverGif: null, galleryImages: ['/media/g1.webp', '/media/g2.webp'] },
    ...over,
  }) as StorefrontProductDetail;

describe('buildProductJsonLd', () => {
  it.each([
    ['AVAILABLE', 'https://schema.org/InStock'],
    ['PRE_SALE', 'https://schema.org/PreOrder'],
    ['OUT_OF_STOCK', 'https://schema.org/OutOfStock'],
  ] as const)('maps %s to %s with the final price in BRL', (saleState, availability) => {
    const ld = buildProductJsonLd(product({ saleState }), 'https://loja.example/produtos/desejo');
    expect(ld.offers).toEqual({
      '@type': 'Offer',
      url: 'https://loja.example/produtos/desejo',
      price: '99.90',
      priceCurrency: 'BRL',
      availability,
    });
    expect(ld.image).toEqual(['https://loja.example/media/g1.webp', 'https://loja.example/media/g2.webp']);
  });

  it('omits the offer when the product has no price yet', () => {
    expect(buildProductJsonLd(product({ pricing: null }), undefined).offers).toBeUndefined();
  });
});

describe('serializeJsonLd', () => {
  it('escapes < so text cannot close the script tag', () => {
    const out = serializeJsonLd({ description: 'a </script><b>' });
    expect(out).not.toContain('</script>');
    expect(JSON.parse(out)).toEqual({ description: 'a </script><b>' });
  });
});
