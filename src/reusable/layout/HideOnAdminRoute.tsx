'use client';

import React from 'react';
import { usePathname } from 'next/navigation';

/** True for `/admin` and everything under it (the admin login included). */
export function isAdminPath(pathname: string | null): boolean {
  return pathname === '/admin' || (pathname?.startsWith('/admin/') ?? false);
}

/**
 * Renders its children everywhere except under `/admin`, so storefront chrome
 * (the footer) never appears inside the admin. Server components passed as
 * children stay server-rendered.
 */
export function HideOnAdminRoute({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (isAdminPath(pathname)) return null;
  return <>{children}</>;
}
