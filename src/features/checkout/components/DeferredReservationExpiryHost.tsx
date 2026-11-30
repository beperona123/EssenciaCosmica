'use client';

import { deferUntilAfterLoad } from '@/reusable/layout/deferUntilAfterLoad';

/**
 * perf-home-startup-js: the reservation host (axios, the expiry dialog) mounts after the page load.
 * On mount it reads the holds again, so an expiry that happened meanwhile is still shown.
 */
export const DeferredReservationExpiryHost = deferUntilAfterLoad(() =>
  import('./ReservationExpiryHost').then((mod) => mod.ReservationExpiryHost),
);
