import React from 'react';
import { Loader2 } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';

/**
 * Route-level loading state for the admin (admin-layout-legibility AD2): a
 * page that compiles or fetches slowly shows this instead of nothing.
 */
export function AdminLoading({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] w-full items-center justify-center gap-3 text-umber">
      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
      <Typography as="span" variant="body" color="light-bg" className="text-umber">
        {label}
      </Typography>
    </div>
  );
}
