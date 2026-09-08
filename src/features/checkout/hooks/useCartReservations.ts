"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCartStore } from '@/store/useCartStore';

/**
 * Client-side view of this cart's stock holds, backed by
 * `GET/PUT /api/cart/reservations`.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 *
 * - `GET`s on mount and on window focus.
 * - `reserve(...)` `PUT`s a single line (add / stepper / remove) and returns
 *   the grant so the caller can cap the stored cart quantity.
 * - Ticks `secondsLeft` down locally once per second from `soonestExpiresAt`;
 *   when it reaches zero it re-`PUT`s every current cart line and refreshes
 *   `shortfalls` (reset when everything is still available, populated when a
 *   line can no longer be granted in full).
 */

const ENDPOINT = '/api/cart/reservations';

export interface ReservationHold {
  batchId: string;
  quantity: number;
  expiresAt: string;
}

export interface ReserveInput {
  productId?: string;
  batchId?: string;
  quantity: number;
}

export interface ReserveResult {
  batchId: string;
  granted: number;
  requested: number;
  expiresAt: string | null;
  shortfall: number;
}

export interface Shortfall {
  batchId: string;
  productId?: string;
  requested: number;
  granted: number;
  short: number;
}

interface HoldsResponse {
  holds: ReservationHold[];
  soonestExpiresAt: string | null;
}

function secondsUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return ms <= 0 ? 0 : Math.ceil(ms / 1000);
}

export function useCartReservations() {
  const items = useCartStore((s) => s.items);

  const [holds, setHolds] = useState<ReservationHold[]>([]);
  const [soonestExpiresAt, setSoonestExpiresAt] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [shortfalls, setShortfalls] = useState<Shortfall[]>([]);
  const [storeUnavailable, setStoreUnavailable] = useState(false);

  const revalidatingRef = useRef(false);
  const expiryHandledRef = useRef<string | null>(null);
  // Keep the latest cart lines reachable from async callbacks without re-arming
  // the interval each time the cart changes.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Only ever called from async code (never an effect body), so the setState
  // calls here run in a microtask — safe.
  const applyHolds = useCallback((data: HoldsResponse) => {
    setHolds(data.holds ?? []);
    setSoonestExpiresAt(data.soonestExpiresAt ?? null);
    setSecondsLeft(secondsUntil(data.soonestExpiresAt ?? null));
  }, []);

  const fetchHolds = useCallback(async () => {
    try {
      const res = await fetch(ENDPOINT, { method: 'GET' });
      if (!res.ok) {
        setStoreUnavailable(true);
        applyHolds({ holds: [], soonestExpiresAt: null });
        return;
      }
      setStoreUnavailable(false);
      applyHolds((await res.json()) as HoldsResponse);
    } catch {
      setStoreUnavailable(true);
      applyHolds({ holds: [], soonestExpiresAt: null });
    }
  }, [applyHolds]);

  const reserve = useCallback(
    async (input: ReserveInput): Promise<ReserveResult> => {
      const res = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        setStoreUnavailable(true);
        const err = new Error('reservation-unavailable') as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      setStoreUnavailable(false);
      const result = (await res.json()) as ReserveResult;

      setShortfalls((prev) => {
        const rest = prev.filter((s) => s.batchId !== result.batchId);
        if (result.shortfall > 0) {
          rest.push({
            batchId: result.batchId,
            productId: input.productId,
            requested: result.requested,
            granted: result.granted,
            short: result.shortfall,
          });
        }
        return rest;
      });

      await fetchHolds();
      return result;
    },
    [fetchHolds],
  );

  const revalidateAll = useCallback(async () => {
    if (revalidatingRef.current) return;
    revalidatingRef.current = true;
    try {
      const lines = itemsRef.current;
      const next: Shortfall[] = [];
      for (const line of lines) {
        try {
          const res = await fetch(ENDPOINT, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ productId: line.productId, quantity: line.quantity }),
          });
          if (!res.ok) {
            setStoreUnavailable(true);
            continue;
          }
          setStoreUnavailable(false);
          const result = (await res.json()) as ReserveResult;
          if (result.shortfall > 0) {
            next.push({
              batchId: result.batchId,
              productId: line.productId,
              requested: result.requested,
              granted: result.granted,
              short: result.shortfall,
            });
          }
        } catch {
          setStoreUnavailable(true);
        }
      }
      setShortfalls(next);
      await fetchHolds();
    } finally {
      revalidatingRef.current = false;
    }
  }, [fetchHolds]);

  // GET on mount + window focus.
  useEffect(() => {
    const run = () => {
      void fetchHolds();
    };
    run();
    window.addEventListener('focus', run);
    return () => window.removeEventListener('focus', run);
  }, [fetchHolds]);

  // Local 1s countdown. setState happens inside the interval callback, not the
  // effect body, so it does not cascade renders synchronously.
  useEffect(() => {
    if (!soonestExpiresAt) return;
    const id = setInterval(() => {
      setSecondsLeft(secondsUntil(soonestExpiresAt));
    }, 1000);
    return () => clearInterval(id);
  }, [soonestExpiresAt]);

  // When the countdown crosses zero, re-reserve every current cart line once.
  useEffect(() => {
    if (secondsLeft !== 0 || !soonestExpiresAt) return;
    if (expiryHandledRef.current === soonestExpiresAt) return;
    expiryHandledRef.current = soonestExpiresAt;
    void revalidateAll();
  }, [secondsLeft, soonestExpiresAt, revalidateAll]);

  const grantedFor = useCallback(
    (batchId: string): number | null => {
      const hold = holds.find((h) => h.batchId === batchId);
      return hold ? hold.quantity : null;
    },
    [holds],
  );

  return useMemo(
    () => ({
      holds,
      soonestExpiresAt,
      secondsLeft,
      shortfalls,
      storeUnavailable,
      hasHolds: holds.length > 0,
      grantedFor,
      reserve,
      refresh: fetchHolds,
      revalidateAll,
    }),
    [
      holds,
      soonestExpiresAt,
      secondsLeft,
      shortfalls,
      storeUnavailable,
      grantedFor,
      reserve,
      fetchHolds,
      revalidateAll,
    ],
  );
}
