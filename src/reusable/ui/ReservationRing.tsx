"use client";

import React from 'react';
import { cn } from '@/lib/utils';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

/**
 * Borderless ring countdown for the cart's stock reservation, shown at the
 * bottom of the order summary. The arc empties clockwise from 12 o'clock as
 * the hold runs down, with the time left in the centre; in the last minutes
 * only the arc's colour changes.
 *
 * Presentational: pass `status`, `secondsLeft` and `ttlSeconds` from
 * `useCartReservations`.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 */

const RADIUS = 28;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export type ReservationRingStatus = 'idle' | 'loading' | 'reserved' | 'ending' | 'unreserved' | 'unavailable';

export interface ReservationRingProps {
  status: ReservationRingStatus;
  secondsLeft: number | null;
  ttlSeconds: number;
  onReserveAgain?: () => void;
  isReserving?: boolean;
  className?: string;
}

/** `m:ss`, floored, never negative. */
export function formatRingTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, '0')}`;
}

export function ReservationRing({
  status,
  secondsLeft,
  ttlSeconds,
  onReserveAgain,
  isReserving = false,
  className,
}: ReservationRingProps) {
  if (status === 'idle' || status === 'loading') return null;

  const isLive = status === 'reserved' || status === 'ending';
  const left = isLive ? Math.max(0, secondsLeft ?? 0) : 0;
  const fraction = ttlSeconds > 0 ? Math.min(1, left / ttlSeconds) : 0;
  const dashOffset = -RING_CIRCUMFERENCE * (1 - fraction);

  let title: string;
  let detail: string;
  if (isLive) {
    title = 'Seus itens estão reservados';
    detail = 'Finalize o pagamento antes do tempo acabar.';
  } else if (status === 'unavailable') {
    title = 'Não foi possível confirmar a reserva do seu carrinho.';
    detail = 'Tente novamente em instantes.';
  } else {
    title = 'Sua reserva acabou';
    detail = 'Reserve de novo para pagar.';
  }

  return (
    <div data-testid="reservation-ring" className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-center gap-3">
        <div
          role="timer"
          aria-label={isLive ? `Reserva termina em ${formatRingTime(left)}` : title}
          className="relative h-16 w-16 shrink-0"
        >
          <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90 overflow-visible" aria-hidden="true">
            <circle cx="32" cy="32" r={RADIUS} fill="none" strokeWidth="4" className="stroke-umber/15" />
            <circle
              data-testid="reservation-ring-arc"
              cx="32"
              cy="32"
              r={RADIUS}
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className={cn(
                'transition-[stroke-dashoffset,stroke] duration-1000 ease-linear motion-reduce:transition-none',
                status === 'ending' ? 'stroke-warning' : 'stroke-primary',
                !isLive && 'opacity-0',
              )}
            />
          </svg>
          <Typography
            as="span"
            variant="timer"
            color="light-bg"
            data-testid="reservation-ring-time"
            className="absolute inset-0 flex items-center justify-center font-medium"
          >
            {formatRingTime(left)}
          </Typography>
        </div>
        <div className="flex min-w-0 flex-col">
          <Typography
            as="span"
            variant="body"
            color={isLive ? 'light-bg' : 'inherit'}
            className={cn('!text-sm font-medium', !isLive && 'text-error')}
          >
            {title}
          </Typography>
          <Typography as="span" variant="body" color="light-bg" className="!text-xs lg:!text-sm">
            {detail}
          </Typography>
        </div>
      </div>
      {!isLive && onReserveAgain && (
        <Button
          type="button"
          variant="subtleHighlight"
          onClick={onReserveAgain}
          isLoading={isReserving}
          className="self-start"
        >
          {status === 'unavailable' ? 'Tentar novamente' : 'Reservar novamente'}
        </Button>
      )}
    </div>
  );
}
