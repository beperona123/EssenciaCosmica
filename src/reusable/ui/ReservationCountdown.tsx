"use client";

import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * "Seus itens estão reservados por mm:ss" — a live countdown to the soonest hold expiry.
 *
 * Presentational only: pass `secondsLeft` from `useCartReservations`. Renders
 * nothing when `secondsLeft` is `null` (the cart has no live holds), so it can
 * be dropped into checkout and the mini-cart unconditionally.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 */

export interface ReservationCountdownProps {
  secondsLeft: number | null;
  className?: string;
  /** Screen-reader / prefix label. Defaults to pt-BR "Seus itens estão reservados por". */
  label?: string;
}

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ReservationCountdown({
  secondsLeft,
  className,
  label = 'Seus itens estão reservados por',
}: ReservationCountdownProps) {
  if (secondsLeft === null) return null;

  return (
    <span
      data-testid="reservation-countdown"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-secondary-container/30 px-2 py-1 font-body text-xs text-on-surface',
        className,
      )}
      aria-live="polite"
    >
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {label} {formatMmSs(secondsLeft)}
      </span>
    </span>
  );
}
