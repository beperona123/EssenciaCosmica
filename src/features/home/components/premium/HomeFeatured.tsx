import { cache } from "react";
import { connection } from "next/server";
import { ArrowRight } from "lucide-react";
import { HOME_FEATURED } from "@/features/home/featuredProducts";
import { getFeaturedProduct } from "@/services/products/featured-product.service";
import { productHref } from "@/features/products/lib/productHref";
import { heroStockCopy } from "@/features/home/components/HeroProductCta";
import { Typography } from "@/reusable/ui/typography";
import { buttonVariants } from "@/reusable/ui/button";
import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import { ManifestoSection } from "./ManifestoSection";
import { BlendSection } from "./BlendSection";
import { RitualSection } from "./RitualSection";
import { FoundersEditorial } from "./FoundersEditorial";
import { FaqEditorial } from "./FaqEditorial";
import { ClosingCta } from "./ClosingCta";

/**
 * The parts of the premium home that read the featured product per request (link, remaining units,
 * batch state). Each is rendered inside its own <Suspense> by the page, so the hero photo and copy
 * stay in the prerendered static shell and paint with the HTML (cacheComponents).
 */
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

/** Holds the CTA's space while it streams in, so nothing shifts; no link until the product is known. */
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
