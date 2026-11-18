import type { ReactNode } from "react";
import { ReservationExpiryHost } from "@/features/checkout/components/ReservationExpiryHost";
import { PrelaunchBanner } from "@/features/storefront/components/PrelaunchBanner";

// Unlike `template.tsx`, a layout persists across navigations within the
// group, so the reservation countdown and an open expiry dialog survive
// client-side navigation (cart-reservation-expiry-clarity D1).
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ReservationExpiryHost />
      <PrelaunchBanner />
    </>
  );
}
