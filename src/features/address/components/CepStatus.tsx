import React from 'react';
import { cn } from '@/lib/utils';
import type { CepAutofill } from '../hooks/useCepAutofill';

/**
 * The CEP lookup's status line under the address fields: searching, the
 * manual-entry fallback, or where city and UF came from. A polite live region,
 * so a screen reader hears the form change.
 */
export function CepStatus({ cepAutofill, className }: { cepAutofill?: CepAutofill; className?: string }) {
  const text = cepAutofill?.isLocked ? 'Cidade e estado preenchidos pelo CEP.' : cepAutofill?.hint;
  return (
    <p role="status" aria-live="polite" className={cn('text-xs lg:text-sm font-label min-h-[1em]', className)}>
      {text ?? ''}
    </p>
  );
}
