import { Suspense, type ReactNode } from "react";
import { PublicHeader } from "@/reusable/layout/PublicHeader";
import { DeferredReservationExpiryHost } from "@/features/checkout/components/DeferredReservationExpiryHost";
import { PrelaunchBanner } from "@/features/storefront/components/PrelaunchBanner";

// Unlike `template.tsx`, a layout persists across navigations within the
// group, so the public header, reservation countdown and an open expiry dialog
// never unmount or reload across client-side navigations.
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PublicHeader navItems={[{ label: "Produtos", href: "/produtos" }]} />
      {children}
      <DeferredReservationExpiryHost />
      <Suspense fallback={null}>
        <PrelaunchBanner />
      </Suspense>
    </>
  );
}
