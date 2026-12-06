import { ArrowRight } from "lucide-react";
import { Typography } from "@/reusable/ui/typography";
import { buttonVariants } from "@/reusable/ui/button";
import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import { Grain, Reveal } from "./motion";
import { closingTitle } from "./closingTitle";
import type { SaleState } from "@/services/products/storefront-product.service";

/** The last word before the footer: one product, one action. */
export function ClosingCta({ href, stock, saleState }: { href: string; stock: string | null; saleState: SaleState | null }) {
  return (
    <section className="relative overflow-hidden supports-[overflow:clip]:overflow-clip bg-surface-container py-32 md:py-48">
      <Grain />
      <div
        aria-hidden
        className="absolute left-1/2 top-1/2 size-[70vmax] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,var(--color-secondary-container),transparent)] opacity-40"
      />
      <div className="relative z-10 mx-auto flex max-w-[1600px] flex-col items-center px-page-margin text-center">
        <Reveal>
          <Typography variant="eyebrow" color="accent" className="mb-8">
            {closingTitle(saleState)}
          </Typography>
        </Reveal>
        <Reveal delay={0.08}>
          <Typography variant="display" as="h2" color="dark-bg" className="text-[clamp(3.5rem,12vw,11rem)]">
            Desejo
          </Typography>
        </Reveal>
        <Reveal delay={0.14}>
          <Typography variant="lede" color="dark-bg" className="mx-auto mt-6 opacity-85">
            Feito à mão, consagrado sob a lua e enviado em lotes limitados.
          </Typography>
        </Reveal>
        <Reveal delay={0.18} className="mt-12 flex flex-col items-center gap-5">
          <Link href={href} className={buttonVariants({ variant: "ritual", size: "ritual" })}>
            Adquirir Desejo
            <span className="flex size-8 items-center justify-center rounded-full bg-surface-container/10 transition-transform duration-200 ease-[var(--ease-out-strong)] group-hover:translate-x-1">
              <ArrowRight aria-hidden />
            </span>
          </Link>
          {stock && (
            <Typography variant="eyebrow" color="muted">
              {stock}
            </Typography>
          )}
        </Reveal>
      </div>
    </section>
  );
}
