import type { ReactNode } from "react";
import { PublicHeader } from "@/reusable/layout/PublicHeader";
import { DeferredReservationExpiryHost } from "@/features/checkout/components/DeferredReservationExpiryHost";
import { DeferredPrelaunchBanner } from "@/features/storefront/components/DeferredPrelaunchBanner";

// Unlike `template.tsx`, a layout persists across navigations within the
// group, so the public header, reservation countdown and an open expiry dialog
// never unmount or reload across client-side navigations.
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PublicHeader navItems={[{ label: "Produtos", href: "/produtos" }]} />
      {children}
      <DeferredReservationExpiryHost />
      <DeferredPrelaunchBanner />
    </>
  );
}
