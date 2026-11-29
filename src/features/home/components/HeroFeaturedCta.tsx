import { connection } from 'next/server';
import { HOME_FEATURED } from '@/features/home/featuredProducts';
import { getFeaturedProduct } from '@/services/products/featured-product.service';
import { buttonVariants } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { HeroProductCta } from './HeroProductCta';

/**
 * The hero CTA resolved per request from the cached catalog (tag CATALOG), so its link and remaining
 * units are live. It is the only part of the home that waits for the request: the rest of the page
 * stays in the prerendered static shell (cacheComponents), so the hero photo and copy paint at once
 * instead of waiting for the streamed reveal.
 */
export async function HeroFeaturedCta() {
  await connection();
  const featured = await getFeaturedProduct(HOME_FEATURED);
  return <HeroProductCta featured={featured} />;
}

/** Holds the CTA's space while it streams in, so nothing shifts; no link until the product is known. */
export function HeroCtaPlaceholder() {
  return (
    <div aria-hidden="true" className="invisible flex flex-col items-start gap-3">
      <Typography variant="subhero" as="p" color="dark-bg" className="font-bold">
        {"\u00a0"}
      </Typography>
      <span className={buttonVariants({ variant: 'main', size: 'main' })}>Adquirir Desejo</span>
    </div>
  );
}
