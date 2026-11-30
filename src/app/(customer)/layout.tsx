import type { ReactNode } from "react";
import { DeferredReservationExpiryHost } from "@/features/checkout/components/DeferredReservationExpiryHost";
import { DeferredPrelaunchBanner } from "@/features/storefront/components/DeferredPrelaunchBanner";

// Unlike `template.tsx`, a layout persists across navigations within the
// group, so the reservation countdown and an open expiry dialog survive
// client-side navigation (cart-reservation-expiry-clarity D1).
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <DeferredReservationExpiryHost />
      <DeferredPrelaunchBanner />
    </>
  );
}
