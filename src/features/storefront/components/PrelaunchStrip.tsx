"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import { Typography } from '@/reusable/ui/typography';

// Checa pathname no cliente para ocultar o aviso em /em-breve sem consultar /api/store/status
export function PrelaunchStrip() {
  const pathname = usePathname();
  const isComingSoon = pathname === '/em-breve' || pathname?.startsWith('/em-breve/');
  if (isComingSoon) return null;

  return (
    <div role="status" className="fixed bottom-0 left-0 right-0 z-[70] flex justify-center bg-warning-container px-4 py-1 pointer-events-none">
      <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-warning">
        Pré-lançamento: só você vê a loja
      </Typography>
    </div>
  );
}
