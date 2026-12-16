"use client";

import { useEffect, useMemo } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { create } from 'zustand';
import { errorStatus } from '@/lib/httpError';
import { useCartStore } from '@/store/useCartStore';

/**
 * Store única de reservas de estoque do carrinho (`GET/PUT /api/cart/reservations`),
 * compartilhando um único cronômetro e sincronização no mount/focus entre toda a vitrine.
 * Ao zerar o tempo, passa para `unreserved` sem re-reservar automaticamente até o comprador acionar `reserveAgain()`.
 */

const ENDPOINT = '/api/cart/reservations';
const DEFAULT_TTL_SECONDS = 1800;
const FOCUS_THROTTLE_MS = 30_000;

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
  // True quando o teto por produto (e não o estoque) limitou a concessão
  limitReached?: boolean;
  maxPerProduct?: number;
}

export interface ReserveAgainChange {
  productId: string;
  name: string;
  wanted: number;
  granted: number;
}

// O carrinho já está ajustado ao resolver; em failed (algum PUT falhou) nada foi alterado
export type ReserveAgainOutcome =
  | { kind: 'full' }
  | { kind: 'partial'; changes: ReserveAgainChange[] }
  | { kind: 'soldOut' }
  | { kind: 'failed' };

export type ReportedOutcome = Extract<ReserveAgainOutcome, { kind: 'partial' | 'soldOut' }>;

interface HoldsResponse {
  holds: ReservationHold[];
  soonestExpiresAt: string | null;
  ttlSeconds?: number;
}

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

// Helper de teste para voltar ao estado inicial não carregado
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

// Re-reserva todas as linhas exceto exceptProductId; falha fechado em erro de PUT e publica partial/soldOut em lastOutcome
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
  // Mantém storeUnavailable ativo se algum PUT falhou mesmo que a leitura GET funcione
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

  // PUT renova apenas reservas ainda ativas; se o carrinho inteiro venceu, re-reserva também as demais linhas
  if (wasUnreserved && input.productId) {
    await reserveAgain(input.productId);
  } else {
    await fetchHolds();
  }
  return result;
}

let subscribers = 0;
let lastFetchedAt = 0;
let tickId: ReturnType<typeof setInterval> | null = null;

function tick(): void {
  const { soonestExpiresAt, secondsLeft } = useReservationStore.getState();
  const next = secondsUntil(soonestExpiresAt);
  // Só atualiza a store quando o segundo exibido muda para evitar re-renders desnecessários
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
