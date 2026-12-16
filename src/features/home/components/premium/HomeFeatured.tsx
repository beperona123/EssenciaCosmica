import { cache } from "react";
import { connection } from "next/server";
import { ArrowRight } from "lucide-react";
import { HOME_FEATURED } from "@/features/home/featuredProducts";
import { getFeaturedProduct } from "@/services/products/featured-product.service";
import { productHref } from "@/features/products/lib/productHref";
import { heroStockCopy } from "@/features/home/components/HeroProductCta";
import { Typography } from "@/reusable/ui/typography";
import { buttonVariants } from "@/reusable/ui/button";
import Link from "next/link";
import { ManifestoSection } from "./ManifestoSection";
import { BlendSection } from "./BlendSection";
import { RitualSection } from "./RitualSection";
import { FoundersEditorial } from "./FoundersEditorial";
import { FaqEditorial } from "./FaqEditorial";
import { ClosingCta } from "./ClosingCta";

// Leitura dinâmica por requisição em Suspense para manter foto e texto do hero no shell estático pré-renderizado
const readFeatured = cache(async function readFeatured() {
  await connection();
  const featured = await getFeaturedProduct(HOME_FEATURED);
  return { featured, href: featured ? productHref(featured) : "/produtos", stock: heroStockCopy(featured) };
});

const ARROW = (
  <span className="flex size-8 items-center justify-center rounded-full bg-surface-container/10 transition-transform duration-200 ease-[var(--ease-out-strong)] group-hover:translate-x-1">
    <ArrowRight aria-hidden />
  </span>
);

export async function HeroRitualCta() {
  const { href, stock } = await readFeatured();
  return (
    <>
      <Link href={href} className={buttonVariants({ variant: "ritual", size: "ritual" })}>
        Adquirir Desejo
        {ARROW}
      </Link>
      {stock && (
        <div className="flex items-center gap-3">
          <span aria-hidden className="size-1.5 rounded-full bg-starlight shadow-[0_0_12px_var(--color-starlight)]" />
          <Typography data-testid="hero-stock" variant="eyebrow" color="dark-bg">
            {stock}
          </Typography>
        </div>
      )}
    </>
  );
}

// Reserva a altura do CTA durante o streaming para evitar layout shift
export function HeroRitualCtaPlaceholder() {
  return (
    <span aria-hidden="true" className={`invisible ${buttonVariants({ variant: "ritual", size: "ritual" })}`}>
      Adquirir Desejo
      {ARROW}
    </span>
  );
}

export async function HomeBelowFold() {
  const { featured, href, stock } = await readFeatured();
  return (
    <>
      <ManifestoSection />
      <BlendSection href={href} />
      <RitualSection />
      <FoundersEditorial />
      <FaqEditorial />
      <ClosingCta href={href} stock={stock} saleState={featured?.saleState ?? null} />
    </>
  );
}
