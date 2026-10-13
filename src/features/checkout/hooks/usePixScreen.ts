"use client";

import { create } from 'zustand';

/**
 * How many Pix payment screens are mounted right now (the checkout modal or
 * the order page's inline panel). While one is open the expiry dialog stays
 * closed (cart-stock-reservation "An expired reservation is resolved on any
 * storefront page").
 */
const usePixScreenStore = create<{ open: number }>(() => ({ open: 0 }));

/** Marks a Pix screen as open; call the returned function when it closes. */
export function registerPixScreen(): () => void {
  usePixScreenStore.setState((s) => ({ open: s.open + 1 }));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    usePixScreenStore.setState((s) => ({ open: Math.max(0, s.open - 1) }));
  };
}

export function useIsPixScreenOpen(): boolean {
  return usePixScreenStore((s) => s.open > 0);
}
