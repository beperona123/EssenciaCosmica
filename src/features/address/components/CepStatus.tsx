import React from 'react';
import { cn } from '@/lib/utils';
import { Typography } from '@/reusable/ui/typography';
import type { CepAutofill } from '../hooks/useCepAutofill';

// Live region educada para leitores de tela durante a busca de CEP ou fallback manual
export function CepStatus({ cepAutofill, className }: { cepAutofill?: CepAutofill; className?: string }) {
  const text = cepAutofill?.hint;
  return (
    <Typography
      as="p"
      role="status"
      aria-live="polite"
      variant="label"
      color="inherit"
      className={cn('text-xs lg:text-sm normal-case tracking-normal min-h-[1em]', className)}
    >
      {text ?? ''}
    </Typography>
  );
}
