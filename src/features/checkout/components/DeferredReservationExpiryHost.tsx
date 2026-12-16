'use client';

import { deferUntilAfterLoad } from '@/reusable/layout/deferUntilAfterLoad';

// Monta após o load da página e relê as reservas para ainda exibir expirações ocorridas no intervalo
export const DeferredReservationExpiryHost = deferUntilAfterLoad(() =>
  import('./ReservationExpiryHost').then((mod) => mod.ReservationExpiryHost),
);
