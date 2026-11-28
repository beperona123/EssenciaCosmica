"use client";

import { HeroPhoto } from "./HeroPhoto";
import { m } from "framer-motion";
import { useState, useEffect, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Typography } from "@/reusable/ui/typography";
import { useHeroTexture } from "@/hooks/useHeroTexture";
import { BOTTOM_PAPER_STYLE } from '@/reusable/layout/bottomPaperStyle';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { PublicHeader } from "@/reusable/layout/PublicHeader";

const PageCurlOverlay = dynamic(
  () => import("@/reusable/effects/PageCurlEffect").then((mod) => mod.PageCurlOverlay),
  { ssr: false },
);

/** How long after the reveal the curl may still take to become ready before the paper just goes. */
const CURL_READY_GRACE_MS = 4000;

export function HeroSection({ cta }: { cta?: ReactNode }) {
  const [isRevealed, setIsRevealed] = useState(false);
  const [isBottomPaperRemoved, setIsBottomPaperRemoved] = useState(false);
  const [isWebGLReady, setIsWebGLReady] = useState(false);
  const [isCurlUnavailable, setIsCurlUnavailable] = useState(false);
  // Without the curl the paper goes at the reveal (see the fallback effect below).
  const isPaperGone = isBottomPaperRemoved || (isRevealed && isCurlUnavailable);

  const bottomCanvas = useHeroTexture("/images/tile_bottom.webp");

  useEffect(() => {
    // Force scroll to top on page reload
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);

    // Step 1: Slide left after 1 second
    const timer = setTimeout(() => {
      setIsRevealed(true);
    }, 1000);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isPaperGone) {
      document.body.style.position = 'fixed';
      document.body.style.top = '0px';
      document.body.style.width = '100%';
      document.body.style.overflowY = 'scroll';
    } else {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      document.body.style.overflowY = '';
    }
    return () => {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      document.body.style.overflowY = '';
    };
  }, [isPaperGone]);

  // Without the curl (no WebGL, or its chunk or texture never arrives) the paper would cover the
  // hero and lock the page forever: drop it at the reveal when the effect says it cannot run, and
  // in any case once the effect is still not ready a while after the reveal.
  useEffect(() => {
    if (!isRevealed || isWebGLReady || isPaperGone) return;
    const fallbackTimer = setTimeout(() => setIsBottomPaperRemoved(true), CURL_READY_GRACE_MS);
    return () => clearTimeout(fallbackTimer);
  }, [isRevealed, isWebGLReady, isPaperGone]);

  const handleRevealComplete = () => {
    // Step 2: Unmount Bottom Paper when animation completes
    setIsBottomPaperRemoved(true);
  };

  return (
    <section className="relative h-svh w-full flex items-center justify-center overflow-hidden bg-surface">
      {/* 1. Background Layer (z-10) */}
      <div className="absolute inset-0 z-10 flex flex-col justify-end">
        {/* Product Image: full width, stuck to bottom; one art-directed photo (mobile or desktop) */}
        <div className="relative w-full h-[95svh]">
          <HeroPhoto />
          <m.div
            className="hidden md:block absolute inset-0 bg-gradient-to-r from-void-black/60 via-void-black/30 to-transparent"
            initial={{ opacity: 0, x: -1000 }}
            animate={isRevealed ? { opacity: 1, x: 0 } : { opacity: 0, x: -1000 }}
            transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}>
          </m.div>
          <m.div
            className="block md:hidden absolute inset-0 bg-gradient-to-r from-void-black/60 via-void-black/30 to-transparent"
            initial={{ opacity: 0, x: -300 }}
            animate={isRevealed ? { opacity: 1, x: 0 } : { opacity: 0, x: -300 }}
            transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}>
          </m.div>
        </div>
      </div>

      {/* Hero Copy (z-10, aligned to LEFT on top of product image) */}
      <div className="absolute inset-0 z-10 flex items-center justify-start px-page-margin">
        <m.div
          className="max-w-[80%] pt-[20vh] md:pt-[20vh] text-left justify-start md:max-w-[65%]"
          // Visible in the server HTML (first paint / LCP); the reveal only slides it in.
          initial={{ x: -50 }}
          animate={isRevealed ? { x: 0 } : { x: -50 }}
          transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}
        >
          <Typography variant="hero" as="h1" color="dark-bg">
            Ative o magnetismo que existe em você.
          </Typography>
          <Typography variant="subhero" as="p" color="dark-bg">
            <span className="font-bold">Baunilha, Rosa, Lavanda e Sândalo:</span> Essências ardentes do universo prontas para um ritual diário de ativação da energia de atração.
          </Typography>
          {cta}
        </m.div>
      </div>

      {/* 2. Navbar Layer */}
      <PublicHeader navItems={[{ label: 'Produtos', href: '/produtos' }]} animateIntro={true} isRevealed={isRevealed} />

      {/* 2.5 Static Fallback Image while WebGL loads (z-[31]) */}
      {!isWebGLReady && !isPaperGone && (
        // C1: the same torn-paper geometry as the WebGL canvas and the header,
        // so the hand-off from this fallback never shifts the tear or the logo.
        <div
          data-testid="hero-paper-fallback"
          className="absolute inset-0 z-[31] pointer-events-none flex items-center justify-center"
          style={BOTTOM_PAPER_STYLE}
        >
          <LogoIcon className="w-[46svh] h-[46svh] text-[color:var(--color-logo-color)]" />
        </div>
      )}

      {/* 3. Bottom Paper Overlay Layer (z-30) */}
      {!isPaperGone && (
        <PageCurlOverlay
          isRevealed={isRevealed && isWebGLReady}
          onComplete={handleRevealComplete}
          onLoaded={() => setIsWebGLReady(true)}
          onUnavailable={() => setIsCurlUnavailable(true)}
          curlDuration={1.5}
          canvas={bottomCanvas}
        />
      )}
    </section>
  );
}
