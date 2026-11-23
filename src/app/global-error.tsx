'use client';

import { useEffect, useRef } from 'react';
import { Bodoni_Moda, Cormorant_Garamond, EB_Garamond, Cinzel } from 'next/font/google';
import './globals.css';
import { DEFAULT_DESIGN_CONFIG } from '@/reusable/providers/DesignSystemProvider';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

// Same fonts as layout.tsx: this file replaces the root layout while it is shown.
const bodoniModa = Bodoni_Moda({ variable: '--font-bodoni-moda', subsets: ['latin'], display: 'swap' });
const cormorantGaramond = Cormorant_Garamond({ variable: '--font-cormorant-garamond', subsets: ['latin'], display: 'swap' });
const ebGaramond = EB_Garamond({ variable: '--font-eb-garamond', subsets: ['latin'], display: 'swap' });
const cinzel = Cinzel({ variable: '--font-cinzel', subsets: ['latin'], display: 'swap' });

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The design tokens, written from the static defaults. DesignSystemProvider is not used here on
 * purpose: it reads localStorage and may be the very thing that failed, and the error screen has
 * to render regardless. A visitor's custom theme is not restored on this screen.
 */
const TOKENS_CSS = `:root {
${Object.entries(DEFAULT_DESIGN_CONFIG.colors).map(([name, value]) => `  --color-${kebab(name)}: ${value};`).join('\n')}
  --font-headline: var(--font-cinzel), serif;
  --font-body: var(--font-eb-garamond), serif;
  --font-label: var(--font-eb-garamond), serif;
  --radius: ${DEFAULT_DESIGN_CONFIG.spacing.radius};
  --page-margin: ${DEFAULT_DESIGN_CONFIG.spacing.pageMargin};
  --button-gradient: ${DEFAULT_DESIGN_CONFIG.components.buttonGradient};
  --button-shadow: ${DEFAULT_DESIGN_CONFIG.components.buttonShadow};
  --button-text-color: ${DEFAULT_DESIGN_CONFIG.components.buttonTextColor};
}`;

/**
 * Root error boundary: shown when the root layout itself fails to render. It never reads
 * `error` (its message and digest stay out of the page) and does not report anything yet.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A screen reader user must hear that the page failed; the button stays one Tab away.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <html
      lang="pt-BR"
      className={`${bodoniModa.variable} ${cormorantGaramond.variable} ${ebGaramond.variable} ${cinzel.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col items-center justify-center gap-6 px-[var(--page-margin)] text-center">
        <title>Algo deu errado | Essência Cósmica</title>
        <style dangerouslySetInnerHTML={{ __html: TOKENS_CSS }} />
        <Typography as="h1" variant="h1" color="light-bg" tabIndex={-1} ref={headingRef} className="outline-none">
          Algo deu errado
        </Typography>
        <Typography variant="body" color="light-bg">
          Não foi possível carregar esta página. Tente novamente em instantes.
        </Typography>
        {/* Solid primary instead of the default gradient (white on its light end is 3.18:1) and a primary focus ring (the default white one is about 1.6:1 on this page). */}
        <Button variant="default" className="bg-none bg-primary focus-visible:ring-primary" onClick={() => retry()}>
          Tentar novamente
        </Button>
      </body>
    </html>
  );
}
