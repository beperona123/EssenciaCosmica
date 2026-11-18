'use client';

import React from 'react';
import { useLinkStatus } from 'next/link';
import { Loader2 } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';

/**
 * Pending feedback for an admin link (admin-layout-legibility AD2). Render it
 * inside a `<Link>`: a client page behind a slow RSC request never mounts a
 * route-level `loading.tsx` (the router keeps the old page until the response
 * lands), so the clicked link has to show that the navigation is under way.
 */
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
