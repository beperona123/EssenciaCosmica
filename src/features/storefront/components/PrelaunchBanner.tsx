"use client";

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { Typography } from '@/reusable/ui/typography';

/**
 * AD34: before launch the gate lets only admins and allowlisted IPs see the
 * storefront, so the owner always saw it as if it were public. This strip says so
 * on gated storefront routes, but stays hidden on `/em-breve` which is public.
 */
export function PrelaunchBanner() {
  const pathname = usePathname();
  const isComingSoon = pathname === '/em-breve' || pathname?.startsWith('/em-breve/');
  const [isPrelaunch, setIsPrelaunch] = useState(false);

  useEffect(() => {
    if (isComingSoon) return;
    let alive = true;
    axios
      .get('/api/store/status')
      .then((res) => {
        if (alive) setIsPrelaunch(res.data?.data?.isLaunched === false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isComingSoon]);

  if (isComingSoon || !isPrelaunch) return null;
  return (
    <div role="status" className="fixed bottom-0 left-0 right-0 z-[70] flex justify-center bg-warning-container px-4 py-1 pointer-events-none">
      <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-warning">
        Pré-lançamento: só você vê a loja
      </Typography>
    </div>
  );
}
