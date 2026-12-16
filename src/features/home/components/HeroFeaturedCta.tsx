import { connection } from 'next/server';
import { HOME_FEATURED } from '@/features/home/featuredProducts';
import { getFeaturedProduct } from '@/services/products/featured-product.service';
import { buttonVariants } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { HeroProductCta } from './HeroProductCta';

// Único trecho dinâmico da home (tag CATALOG) para foto e texto do hero permanecerem no shell estático pré-renderizado
export async function HeroFeaturedCta() {
  await connection();
  const featured = await getFeaturedProduct(HOME_FEATURED);
  return <HeroProductCta featured={featured} />;
}

// Reserva a altura do CTA durante o streaming para evitar layout shift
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
