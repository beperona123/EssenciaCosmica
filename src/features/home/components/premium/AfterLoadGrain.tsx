"use client";

import type { ReactNode } from "react";
import { useAfterLoad } from "@/hooks/useAfterLoad";

// Adia decorações abaixo da dobra até o evento load porque loading="lazy" ainda baixa imagens perto da dobra antes do LCP no celular
export function AfterLoad({ children }: { children: ReactNode }) {
  return useAfterLoad() ? children : null;
}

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
