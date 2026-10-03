import React from 'react';
import { cn } from '@/lib/utils';
import type { CepAutofill } from '../hooks/useCepAutofill';

/**
 * The CEP lookup's status line under the address fields: searching or the
 * manual-entry fallback. A polite live region, so a screen reader hears the
 * form change. Locked city/UF explain themselves (a lock and a field note),
 * so nothing shows here for them (`address-cep-autofill` D5).
 */
export function CepStatus({ cepAutofill, className }: { cepAutofill?: CepAutofill; className?: string }) {
  const text = cepAutofill?.hint;
  return (
    <p role="status" aria-live="polite" className={cn('text-xs lg:text-sm font-label min-h-[1em]', className)}>
      {text ?? ''}
    </p>
  );
}
