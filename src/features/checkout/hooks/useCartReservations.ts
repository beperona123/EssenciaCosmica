"use client";

import { useEffect, useMemo } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { create } from 'zustand';
import { errorStatus } from '@/lib/httpError';
import { useCartStore } from '@/store/useCartStore';

/**
 * Client-side view of this cart's stock holds, backed by
 * `GET/PUT /api/cart/reservations`.
 *
 * Contract: `openspec/specs/cart-stock-reservation/spec.md`.
 *
 * One shared store for every consumer (the storefront-wide
 * `ReservationExpiryHost`, checkout, header dropdown, product page), so there
 * is one countdown, one `GET` on mount and on window focus, and one expiry.
 * When the countdown reaches zero nothing is re-reserved automatically:
 * `status` becomes `unreserved` and the host asks the buyer whether to
 * `reserveAgain()`. A partial or sold-out result is published as
 * `lastOutcome`, which the host reports in a dialog.
 */

const ENDPOINT = '/api/cart/reservations';
const DEFAULT_TTL_SECONDS = 1800;
const FOCUS_THROTTLE_MS = 30_000;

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
  /** The per-product limit, not stock, cut the grant (`maxPerProduct` is that limit). */
  limitReached?: boolean;
  maxPerProduct?: number;
}

/** A cart line reserving again could not hold in full (`granted` 0: removed). */
export interface ReserveAgainChange {
  productId: string;
  name: string;
  wanted: number;
  granted: number;
}

/**
 * What reserving again did to the cart (design D4). The cart is already
 * adjusted when it resolves; `failed` (any PUT errored) changed nothing.
 */
export type ReserveAgainOutcome =
  | { kind: 'full' }
  | { kind: 'partial'; changes: ReserveAgainChange[] }
  | { kind: 'soldOut' }
  | { kind: 'failed' };

/** An outcome the buyer must be told about. */
export type ReportedOutcome = Extract<ReserveAgainOutcome, { kind: 'partial' | 'soldOut' }>;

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
  lastOutcome: ReportedOutcome | null;
  storeUnavailable: boolean;
  sawLiveHolds: boolean;
}

const INITIAL: ReservationState = {
  loaded: false,
  holds: [],
  soonestExpiresAt: null,
  secondsLeft: null,
  ttlSeconds: DEFAULT_TTL_SECONDS,
  lastOutcome: null,
  storeUnavailable: false,
  sawLiveHolds: false,
};

const useReservationStore = create<ReservationState>(() => ({ ...INITIAL }));

/** Test helper: back to the initial, unloaded state. */
export function resetCartReservations(): void {
  stopTicker();
  lastFetchedAt = 0;
  useReservationStore.setState({ ...INITIAL });
}

function applyHolds(data: HoldsResponse): void {
  const holds = data.holds ?? [];
  const soonestExpiresAt = data.soonestExpiresAt ?? null;
  const secondsLeft = secondsUntil(soonestExpiresAt);
  const live = holds.length > 0 && (secondsLeft ?? 0) > 0;
  useReservationStore.setState((prev) => ({
    loaded: true,
    holds,
    soonestExpiresAt,
    secondsLeft,
    ttlSeconds: data.ttlSeconds ?? prev.ttlSeconds,
    sawLiveHolds: prev.sawLiveHolds || live,
  }));
  syncTicker();
}

async function fetchHolds(): Promise<void> {
  lastFetchedAt = Date.now();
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

/**
 * PUTs every cart line (except `exceptProductId`, just reserved by `reserve`)
 * at its cart quantity, then adjusts the cart to what was granted: short
 * lines lowered, zero-granted lines removed, the whole cart emptied when
 * nothing at all was granted. Any PUT failing leaves the cart untouched
 * (fails closed). A partial or sold-out result is also published as
 * `lastOutcome`, so the dialog shows whichever page triggered it.
 */
export async function reserveAgain(exceptProductId?: string): Promise<ReserveAgainOutcome> {
  const lines = useCartStore.getState().items.filter((line) => line.productId !== exceptProductId);
  if (lines.length === 0) {
    if (exceptProductId) await fetchHolds();
    return { kind: 'full' };
  }

  const changes: ReserveAgainChange[] = [];
  let putFailed = false;
  for (const line of lines) {
    try {
      const res = await axios.put<ReserveResult>(ENDPOINT, { productId: line.productId, quantity: line.quantity });
      if (res.data.granted < line.quantity) {
        changes.push({ productId: line.productId, name: line.name, wanted: line.quantity, granted: res.data.granted });
      }
    } catch {
      putFailed = true;
    }
  }

  let outcome: ReserveAgainOutcome;
  if (putFailed) {
    outcome = { kind: 'failed' };
  } else if (changes.length === 0) {
    outcome = { kind: 'full' };
  } else if (!exceptProductId && changes.length === lines.length && changes.every((c) => c.granted === 0)) {
    useCartStore.getState().clearCart();
    outcome = { kind: 'soldOut' };
  } else {
    const cart = useCartStore.getState();
    for (const change of changes) {
      if (change.granted === 0) cart.removeItem(change.productId);
      else cart.updateQuantity(change.productId, change.granted);
    }
    outcome = { kind: 'partial', changes };
  }

  await fetchHolds();
  // A readable store does not mean every line was reserved: keep the cart
  // reported as unavailable rather than merely unreserved.
  if (putFailed) useReservationStore.setState({ storeUnavailable: true });
  if (outcome.kind === 'partial' || outcome.kind === 'soldOut') {
    useReservationStore.setState({ lastOutcome: outcome });
  }
  return outcome;
}

function dismissOutcome(): void {
  useReservationStore.setState({ lastOutcome: null });
}

async function reserve(input: ReserveInput): Promise<ReserveResult> {
  const wasUnreserved =
    useReservationStore.getState().loaded &&
    !hasLiveHolds(useReservationStore.getState()) &&
    useCartStore.getState().items.some((i) => i.productId !== input.productId) &&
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
  useReservationStore.setState({ storeUnavailable: false });

  // A PUT only refreshes holds that are still alive, so when the whole cart
  // had lapsed, re-reserve its other lines too (this line was just PUT). Those
  // lines are adjusted right away, and the outcome is published so the expiry
  // host reports every change.
  if (wasUnreserved && input.productId) {
    await reserveAgain(input.productId);
  } else {
    await fetchHolds();
  }
  return result;
}

// --- one shared 1s tick and focus listener while anything is subscribed ---

let subscribers = 0;
let lastFetchedAt = 0;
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
  if (useCartStore.getState().items.length === 0) return;
  if (Date.now() - lastFetchedAt < FOCUS_THROTTLE_MS) return;
  void fetchHolds();
}

function subscribe(): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    window.addEventListener('focus', onFocus);
    if (!useReservationStore.getState().loaded || Date.now() - lastFetchedAt >= FOCUS_THROTTLE_MS) {
      void fetchHolds();
    }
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
  const hasItems = itemCount > 0;

  useEffect(() => {
    if (!hasItems) return;
    return subscribe();
  }, [hasItems]);

  return useMemo(() => {
    const status = reservationStatus({
      itemCount,
      loaded: state.loaded,
      storeUnavailable: state.storeUnavailable,
      holdCount: state.holds.length,
      secondsLeft: state.secondsLeft,
    });
    const expiryReason: 'expired' | 'returned' = state.sawLiveHolds ? 'expired' : 'returned';
    return {
      holds: state.holds,
      soonestExpiresAt: state.soonestExpiresAt,
      secondsLeft: state.secondsLeft,
      ttlSeconds: state.ttlSeconds,
      lastOutcome: state.lastOutcome,
      storeUnavailable: state.storeUnavailable,
      hasHolds: state.holds.length > 0,
      status,
      expiryReason,
      grantedFor: (batchId: string): number | null =>
        state.holds.find((h) => h.batchId === batchId)?.quantity ?? null,
      reserve,
      reserveAgain: () => reserveAgain(),
      dismissOutcome,
      refresh: fetchHolds,
    };
  }, [state, itemCount]);
}
