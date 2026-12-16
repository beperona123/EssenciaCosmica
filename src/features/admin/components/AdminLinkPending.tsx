'use client';

import React from 'react';
import { useLinkStatus } from 'next/link';
import { Loader2 } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';

// Feedback imediato dentro de <Link> porque rotas cliente atrás de RSC lento não montam loading.tsx até a resposta chegar
export function AdminLinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" aria-live="polite" className="ml-2 inline-flex items-center gap-1">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <Typography
        as="span"
        variant="label"
        color="light-bg"
        className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
      >
        Carregando…
      </Typography>
    </span>
  );
}
