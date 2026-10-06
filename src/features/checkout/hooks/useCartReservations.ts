"use client";

import { useEffect, useMemo } from 'react';
import axios from 'axios';
import { create } from 'zustand';
import { errorStatus } from '@/lib/httpError';
import { useCartStore } from '@/store/useCartStore';

/**
 * Client-side view of this cart's stock holds, backed by
 * `GET/PUT /api/cart/reservations`.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 *
 * One shared store for every consumer (checkout, item list, header
 * dropdown, product page), so there is one countdown, one `GET` on mount and
 * on window focus, and one expiry. When the countdown reaches zero nothing is
 * re-reserved automatically: `status` becomes `unreserved` and the checkout
 * asks the buyer whether to `reserveAgain()`.
 */

const ENDPOINT = '/api/cart/reservations';
const DEFAULT_TTL_SECONDS = 900;

/** The last stretch of a hold, shown with the warning colour. */
export const ENDING_THRESHOLD_SECONDS = 120;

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
  ttlSeconds?: number;
}

/**
 * - `idle`: the cart is empty.
 * - `loading`: holds not read yet.
 * - `reserved` / `ending`: live holds, more / at most `ENDING_THRESHOLD_SECONDS` left.
 * - `unreserved`: items in the cart but no live hold (expired, or never reserved).
 * - `unavailable`: the reservation store could not be reached.
 */
export type ReservationStatus = 'idle' | 'loading' | 'reserved' | 'ending' | 'unreserved' | 'unavailable';

function secondsUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return ms <= 0 ? 0 : Math.ceil(ms / 1000);
}

interface ReservationState {
  loaded: boolean;
  holds: ReservationHold[];
  soonestExpiresAt: string | null;
  secondsLeft: number | null;
  ttlSeconds: number;
  shortfalls: Shortfall[];
  storeUnavailable: boolean;
}

const INITIAL: ReservationState = {
  loaded: false,
  holds: [],
  soonestExpiresAt: null,
  secondsLeft: null,
  ttlSeconds: DEFAULT_TTL_SECONDS,
  shortfalls: [],
  storeUnavailable: false,
};

const useReservationStore = create<ReservationState>(() => ({ ...INITIAL }));

/** Test helper: back to the initial, unloaded state. */
export function resetCartReservations(): void {
  stopTicker();
  useReservationStore.setState({ ...INITIAL });
}

function applyHolds(data: HoldsResponse): void {
  useReservationStore.setState((prev) => ({
    loaded: true,
    holds: data.holds ?? [],
    soonestExpiresAt: data.soonestExpiresAt ?? null,
    secondsLeft: secondsUntil(data.soonestExpiresAt ?? null),
    ttlSeconds: data.ttlSeconds ?? prev.ttlSeconds,
  }));
  syncTicker();
}

async function fetchHolds(): Promise<void> {
  try {
    const res = await axios.get<HoldsResponse>(ENDPOINT);
    useReservationStore.setState({ storeUnavailable: false });
    applyHolds(res.data);
  } catch {
    useReservationStore.setState({ storeUnavailable: true });
    applyHolds({ holds: [], soonestExpiresAt: null });
  }
}

function hasLiveHolds(state: ReservationState): boolean {
  return state.holds.length > 0 && (state.secondsLeft ?? 0) > 0;
}

/** PUTs every cart line (except `exceptProductId`) and replaces the recorded shortfalls. */
async function reserveAgain(exceptProductId?: string): Promise<void> {
  const lines = useCartStore.getState().items.filter((line) => line.productId !== exceptProductId);
  const next: Shortfall[] = [];
  let putFailed = false;
  for (const line of lines) {
    try {
      const res = await axios.put<ReserveResult>(ENDPOINT, { productId: line.productId, quantity: line.quantity });
      useReservationStore.setState({ storeUnavailable: false });
      if (res.data.shortfall > 0) {
        next.push({
          batchId: res.data.batchId,
          productId: line.productId,
          requested: res.data.requested,
          granted: res.data.granted,
          short: res.data.shortfall,
        });
      }
    } catch {
      putFailed = true;
    }
  }
  useReservationStore.setState((prev) => ({
    shortfalls: exceptProductId
      ? [...prev.shortfalls.filter((s) => s.productId === exceptProductId), ...next]
      : next,
  }));
  await fetchHolds();
  // A readable store does not mean every line was reserved: keep offering
  // "Tentar novamente" rather than reporting the cart as merely unreserved.
  if (putFailed) useReservationStore.setState({ storeUnavailable: true });
}

async function reserve(input: ReserveInput): Promise<ReserveResult> {
  const wasUnreserved =
    useReservationStore.getState().loaded &&
    !hasLiveHolds(useReservationStore.getState()) &&
    input.quantity > 0;

  let result: ReserveResult;
  try {
    const res = await axios.put<ReserveResult>(ENDPOINT, input);
    result = res.data;
  } catch (e) {
    useReservationStore.setState({ storeUnavailable: true });
    const err = new Error('reservation-unavailable') as Error & { status?: number };
    err.status = errorStatus(e);
    throw err;
  }
  useReservationStore.setState((prev) => {
    const rest = prev.shortfalls.filter((s) => s.batchId !== result.batchId);
    if (result.shortfall > 0) {
      rest.push({
        batchId: result.batchId,
        productId: input.productId,
        requested: result.requested,
        granted: result.granted,
        short: result.shortfall,
      });
    }
    return { storeUnavailable: false, shortfalls: rest };
  });

  // A PUT only refreshes holds that are still alive, so when the whole cart
  // had lapsed, re-reserve its other lines too (this line was just PUT).
  if (wasUnreserved && input.productId) {
    await reserveAgain(input.productId);
  } else {
    await fetchHolds();
  }
  return result;
}

// --- one shared 1s tick and focus listener while anything is subscribed ---

let subscribers = 0;
let tickId: ReturnType<typeof setInterval> | null = null;

function tick(): void {
  const { soonestExpiresAt, secondsLeft } = useReservationStore.getState();
  const next = secondsUntil(soonestExpiresAt);
  // Only re-render consumers when the shown second changes, and stop at zero.
  if (next !== secondsLeft) useReservationStore.setState({ secondsLeft: next });
  if (next === 0) stopTicker();
}

function stopTicker(): void {
  if (tickId) clearInterval(tickId);
  tickId = null;
}

function syncTicker(): void {
  const { soonestExpiresAt } = useReservationStore.getState();
  stopTicker();
  if (subscribers > 0 && soonestExpiresAt) tickId = setInterval(tick, 1000);
}

function onFocus(): void {
  void fetchHolds();
}

function subscribe(): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    window.addEventListener('focus', onFocus);
    void fetchHolds();
  }
  return () => {
    subscribers -= 1;
    if (subscribers === 0) {
      window.removeEventListener('focus', onFocus);
      stopTicker();
    }
  };
}

export function reservationStatus(input: {
  itemCount: number;
  loaded: boolean;
  storeUnavailable: boolean;
  holdCount: number;
  secondsLeft: number | null;
}): ReservationStatus {
  if (input.itemCount === 0) return 'idle';
  if (!input.loaded) return 'loading';
  if (input.storeUnavailable) return 'unavailable';
  if (input.holdCount > 0 && (input.secondsLeft ?? 0) > 0) {
    return (input.secondsLeft ?? 0) <= ENDING_THRESHOLD_SECONDS ? 'ending' : 'reserved';
  }
  return 'unreserved';
}

export function useCartReservations() {
  const state = useReservationStore();
  const itemCount = useCartStore((s) => s.items.length);

  useEffect(() => subscribe(), []);

  return useMemo(() => {
    const status = reservationStatus({
      itemCount,
      loaded: state.loaded,
      storeUnavailable: state.storeUnavailable,
      holdCount: state.holds.length,
      secondsLeft: state.secondsLeft,
    });
    return {
      holds: state.holds,
      soonestExpiresAt: state.soonestExpiresAt,
      secondsLeft: state.secondsLeft,
      ttlSeconds: state.ttlSeconds,
      shortfalls: state.shortfalls,
      storeUnavailable: state.storeUnavailable,
      hasHolds: state.holds.length > 0,
      status,
      grantedFor: (batchId: string): number | null =>
        state.holds.find((h) => h.batchId === batchId)?.quantity ?? null,
      reserve,
      reserveAgain: () => reserveAgain(),
      refresh: fetchHolds,
    };
  }, [state, itemCount]);
}
