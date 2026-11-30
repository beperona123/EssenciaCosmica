'use client';

import { deferUntilAfterLoad } from '@/reusable/layout/deferUntilAfterLoad';

/**
 * perf-home-startup-js: the cart drawer (drag, reservations, toasts) loads after the page load, at
 * once when it is opened first, or earlier through `preload()` on the first touch of the cart icon.
 */
export const DeferredCartDrawer = deferUntilAfterLoad(
  () => import('./CartDrawer').then((mod) => mod.CartDrawer),
  { now: (props) => props.isOpen },
);
