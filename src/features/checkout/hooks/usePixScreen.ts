"use client";

import { create } from 'zustand';

// Contador de telas Pix montadas; enquanto maior que zero, o diálogo de expiração de reserva permanece fechado
const usePixScreenStore = create<{ open: number }>(() => ({ open: 0 }));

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
