'use client';

import { deferUntilAfterLoad } from '@/reusable/layout/deferUntilAfterLoad';

// Carrega o drawer após o load da página (ou antes via preload() ao tocar no ícone do carrinho)
export const DeferredCartDrawer = deferUntilAfterLoad(
  () => import('./CartDrawer').then((mod) => mod.CartDrawer),
  { now: (props) => props.isOpen },
);
