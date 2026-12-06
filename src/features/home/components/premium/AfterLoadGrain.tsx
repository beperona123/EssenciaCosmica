"use client";

import type { ReactNode } from "react";
import { useAfterLoad } from "@/hooks/useAfterLoad";

/**
 * Below-the-fold decoration waits for the page load (fix-home-snakes-early-fetch): Lantern charges
 * every byte requested before LCP, and `loading="lazy"` still fetches images near the fold on phones.
 */
export function AfterLoad({ children }: { children: ReactNode }) {
  return useAfterLoad() ? children : null;
}

/** The grain texture, only after the load event. */
export function AfterLoadGrain() {
  const afterLoad = useAfterLoad();
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center opacity-[0.07] mix-blend-overlay"
      style={afterLoad ? { backgroundImage: "url('/images/grungy_texture.webp')" } : undefined}
    />
  );
}
