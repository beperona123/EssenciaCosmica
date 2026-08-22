"use client";

import Image from "next/image";
import { TransitionLink as Link } from "@/reusable/ui/TransitionLink";
import { motion } from "framer-motion";
import { useState, useEffect, useRef } from "react";
import { LogoHorizontal } from "@/reusable/brand/LogoHorizontal";
import { LogoIcon } from "@/reusable/brand/LogoIcon";
import { PageCurlOverlay } from "@/reusable/effects/PageCurlEffect";
import { ShoppingCart, User } from "lucide-react";
import { Typography } from "@/reusable/ui/typography";
import { Button } from "@/reusable/ui/button";
import { useStitchedImage } from "@/hooks/useStitchedImage";
import { PublicHeader } from "@/reusable/layout/PublicHeader";

function CanvasRenderer({ canvas, className }: { canvas: HTMLCanvasElement | null, className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current && canvas) {
      containerRef.current.innerHTML = '';
      canvas.className = className || '';
      containerRef.current.appendChild(canvas);
    }
  }, [canvas, className]);

  return <div ref={containerRef} className="absolute inset-0 w-full h-full flex justify-center overflow-hidden pointer-events-none" />;
}

export function HeroSection() {
  const [isRevealed, setIsRevealed] = useState(false);
  const [isBottomPaperRemoved, setIsBottomPaperRemoved] = useState(false);
  const [isWebGLReady, setIsWebGLReady] = useState(false);

  const bottomCanvas = useStitchedImage("/images/Main_Bottom_V2.png", "/images/Tile_Bottom.png");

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
    if (!isBottomPaperRemoved) {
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
  }, [isBottomPaperRemoved]);

  const handleRevealComplete = () => {
    // Step 2: Unmount Bottom Paper when animation completes
    setIsBottomPaperRemoved(true);
  };

  return (
    <section className="relative h-screen w-full flex items-center justify-center overflow-hidden bg-surface">
      {/* 1. Background Layer (z-10) */}
      <div className="absolute inset-0 z-10 flex flex-col justify-end">
        {/* Product Image: full width, stuck to bottom, smaller than screen height (e.g., 85vh) */}
        <div className="hidden md:block relative w-full h-[95vh]">
          <Image
            src="/images/Ref_Frame_Final.png"
            alt="Essência Cósmica Desejo"
            fill
            sizes="100vw"
            className="object-cover object-bottom"
            priority
          />
          <motion.div
            className="absolute inset-0 bg-gradient-to-r from-[#000000]/60 via-[#000000]/30 to-transparent"
            initial={{ opacity: 0, x: -1000 }}
            animate={isRevealed ? { opacity: 1, x: 0 } : { opacity: 0, x: -1000 }}
            transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}>
          </motion.div>
        </div>

        {/* Mobile Background Image */}
        <div className="block md:hidden relative w-full h-[95vh]">
          <Image
            src="/images/Ref_Frame_Final_Mobile.png"
            alt="Essência Cósmica Desejo"
            fill
            sizes="100vw"
            className="object-cover object-bottom"
            priority
          />
          <motion.div
            className="absolute inset-0 bg-gradient-to-r from-[#000000]/60 via-[#000000]/30 to-transparent"
            initial={{ opacity: 0, x: -300 }}
            animate={isRevealed ? { opacity: 1, x: 0 } : { opacity: 0, x: -300 }}
            transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}>
          </motion.div>
        </div>
      </div>

      {/* Hero Copy (z-10, aligned to LEFT on top of product image) */}
      <div className="absolute inset-0 z-10 flex items-center justify-start px-page-margin">
        <motion.div
          className="max-w-[80%] pt-[20vh] md:pt-[20vh] text-left justify-start md:max-w-[65%]"
          initial={{ opacity: 0, x: -50 }}
          animate={isRevealed ? { opacity: 1, x: 0 } : { opacity: 0, x: -50 }}
          transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}
        >
          <Typography variant="hero" as="h1" color="dark-bg">
            Ative o magnetismo que existe em você.
          </Typography>
          <Typography variant="subhero" as="p" color="dark-bg">
            <span className="font-bold">Baunilha, Rosa, Lavanda e Sândalo:</span> Essências ardentes do universo prontas para um ritual diário de ativação da energia de atração.
          </Typography>
          <Link href="/products">
            <Button variant="main" size="main">
              Adquirir Desejo
            </Button>
          </Link>
        </motion.div>
      </div>

      {/* 2. Navbar Layer */}
      <PublicHeader navItems={[{ label: 'Produtos', href: '/produtos' }]} animateIntro={true} isRevealed={isRevealed} />

      {/* 2.5 Static Fallback Image while WebGL loads (z-[31]) */}
      {!isWebGLReady && !isBottomPaperRemoved && (
        <div className="absolute inset-0 z-[31] pointer-events-none">
          <Image
            src="/images/Main_Background_With_Logo.png"
            alt="Bottom Paper Overlay Fallback"
            fill
            sizes="100vw"
            className="object-cover object-top"
            priority
            unoptimized
          />
        </div>
      )}

      {/* 3. Bottom Paper Overlay Layer (z-30) */}
      {!isBottomPaperRemoved && (
        <PageCurlOverlay
          isRevealed={isRevealed && isWebGLReady}
          onComplete={handleRevealComplete}
          onLoaded={() => setIsWebGLReady(true)}
          curlDuration={1.5}
          canvas={bottomCanvas}
        />
      )}
    </section>
  );
}
