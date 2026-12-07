'use client';

import React from 'react';
import { LogoVertical } from '@/reusable/brand/LogoVertical';
import { Typography } from '@/reusable/ui/typography';

export default function ComingSoonPage() {
  return (
    <main
      className="min-h-screen w-full flex flex-col items-center justify-center px-6 py-12 sm:py-16 bg-surface-container text-on-surface text-center relative overflow-hidden selection:bg-primary selection:text-pure-white"
      data-testid="coming-soon-container"
    >
      <div className="max-w-md w-full flex flex-col items-center space-y-8 z-10">
        <div className="w-44 sm:w-52">
          <LogoVertical
            role="img"
            aria-label="Essência Cósmica"
            className="w-full h-auto text-on-surface"
          />
        </div>

        <div className="space-y-4">
          <Typography
            variant="h1"
            as="h1"
            className="font-headline text-3xl sm:text-5xl tracking-tight text-on-surface"
          >
            Em Breve
          </Typography>

          <Typography
            variant="body"
            className="text-on-surface/90 text-base sm:text-lg leading-relaxed"
          >
            Estamos alinhando as energias cósmicas e preparando nossos rituais botânicos.
            Em breve, as portas do nosso santuário estarão abertas para que você vivencie
            nossa alquimia de óleos essenciais e saberes ancestrais.
          </Typography>
        </div>

        <div className="pt-6 w-full flex flex-col items-center gap-4">
          <div aria-hidden="true" className="w-16 h-px bg-tertiary/45" />
          <Typography variant="body" className="text-sm text-on-surface/80">
            Acompanhe nossas revelações cósmicas em nossos canais oficiais.
          </Typography>
        </div>
      </div>
    </main>
  );
}
