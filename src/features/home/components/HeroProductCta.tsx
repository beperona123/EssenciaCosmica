import React from 'react';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { buttonVariants } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import type { FeaturedProduct } from '@/services/products/featured-product.service';

/** The hero's remaining-units line (home-featured-product-hero H2; copy is an owner default). */
export function heroStockCopy(featured: FeaturedProduct | null): string | null {
  if (!featured) return null;
  if (featured.saleState === 'OUT_OF_STOCK') return 'Lote esgotado';
  if (featured.saleState === 'PRE_SALE') return 'Pré-venda: garanta o seu antes do lançamento';
  const n = featured.availableQuantity ?? 0;
  return n === 1 ? 'Resta 1 frasco do lote atual' : `Restam ${n} frascos do lote atual`;
}

/**
 * H1: "Adquirir Desejo" opens the featured product by id (there is no slug;
 * "/produtos/desejo" was always "Produto não encontrado"), or the catalog when
 * nothing is featured. The CTA is the link itself, not a button inside a link.
 */
export function HeroProductCta({ featured }: { featured: FeaturedProduct | null }) {
  const stock = heroStockCopy(featured);
  return (
    <div className="flex flex-col items-start gap-3">
      {stock && (
        <Typography data-testid="hero-stock" variant="subhero" as="p" color="dark-bg" className="font-bold">
          {stock}
        </Typography>
      )}
      <Link href={featured ? `/produtos/${featured.id}` : '/produtos'} className={buttonVariants({ variant: 'main', size: 'main' })}>
        Adquirir Desejo
      </Link>
    </div>
  );
}
