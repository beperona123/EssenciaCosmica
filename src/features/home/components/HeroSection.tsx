"use client";

import { HeroPhoto } from "./HeroPhoto";
import { HeroPaperIntro } from "./HeroPaperIntro";
import { useEffect, type ReactNode } from "react";
import { Typography } from "@/reusable/ui/typography";
import { PublicHeader } from "@/reusable/layout/PublicHeader";

export function HeroSection({ cta }: { cta?: ReactNode }) {
  useEffect(() => {
    // Force scroll to top on page reload
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
  }, []);

  return (
    <section className="relative h-svh w-full flex items-center justify-center overflow-hidden bg-surface">
      {/* 1. Background Layer (z-10) */}
      <div className="absolute inset-0 z-10 flex flex-col justify-end">
        {/* Product Image: full width, stuck to bottom; one art-directed photo (mobile or desktop) */}
        <div className="relative w-full h-[95svh]">
          <HeroPhoto />
          <div className="hero-gradient-intro absolute inset-0 bg-gradient-to-r from-void-black/60 via-void-black/30 to-transparent" />
        </div>
      </div>

      {/* Hero Copy (z-10, aligned to LEFT on top of product image) */}
      <div className="absolute inset-0 z-10 flex items-center justify-start px-page-margin">
        {/* Visible in the server HTML (first paint / LCP); the intro only slides it in (CSS). */}
        <div className="hero-copy-intro max-w-[80%] pt-[20vh] md:pt-[20vh] text-left justify-start md:max-w-[65%]">
          <Typography variant="hero" as="h1" color="dark-bg">
            Ative o magnetismo que existe em você.
          </Typography>
          <Typography variant="subhero" as="p" color="dark-bg">
            <span className="font-bold">Baunilha, Rosa, Lavanda e Sândalo:</span> Essências ardentes do universo prontas para um ritual diário de ativação da energia de atração.
          </Typography>
          {cta}
        </div>
      </div>

      {/* 2. Navbar Layer */}
      <PublicHeader navItems={[{ label: 'Produtos', href: '/produtos' }]} animateIntro={true} />

      {/* 3. The bottom paper (z-[31], over the header paper): tears down the middle on CSS alone. */}
      <HeroPaperIntro />
    </section>
  );
}
