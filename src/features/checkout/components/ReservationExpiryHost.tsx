"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { usePathname, useRouter } from 'next/navigation';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { useOptionalTransition } from '@/reusable/providers/TransitionProvider';
import { useCartStore, type PendingOrder } from '@/store/useCartStore';
import { useCartReservations, type ReserveAgainChange } from '../hooks/useCartReservations';
import { useIsPixScreenOpen } from '../hooks/usePixScreen';

/** A pending order whose status can't be read is kept until its deadline plus this. */
const PENDING_ORDER_GRACE_MS = 2 * 60_000;
/** Deadline assumed while the Pix charge (and so the real deadline) isn't known yet. */
const PENDING_ORDER_FALLBACK_MS = 60 * 60_000;
/** Re-read the pending order at these offsets after its deadline while a page stays open. */
const DEADLINE_RECHECK_DELAY_MS = 3_000;
const DEADLINE_RECHECK_OFFSETS_MS = [
  DEADLINE_RECHECK_DELAY_MS,
  8_000,
  20_000,
  45_000,
  PENDING_ORDER_GRACE_MS + DEADLINE_RECHECK_DELAY_MS,
] as const;

/** The Pix deadline, or the fallback window while the charge isn't known. */
function pendingOrderDeadline(order: PendingOrder): number {
  return order.expiresAt
    ? new Date(order.expiresAt).getTime()
    : new Date(order.placedAt).getTime() + PENDING_ORDER_FALLBACK_MS;
}

function changeLine(change: ReserveAgainChange): string {
  return change.granted === 0
    ? `${change.name}: esgotado, removido do carrinho`
    : `${change.name}: você queria ${change.wanted}, restam ${change.granted}`;
}

/**
 * The storefront-wide end of a cart reservation, mounted once in the
 * `(customer)` layout so it survives navigation and keeps the reservation
 * countdown ticking on every page (cart-stock-reservation "An expired
 * reservation is resolved on any storefront page", design D1).
 *
 * - The expiry dialog: items, no live holds, no order awaiting payment and no
 *   Pix screen open. Not dismissable; "Reservar novamente" or "Esvaziar carrinho".
 *   Two copy variants: 'expired' (live holds lapsed on this visit) vs
 *   'returned' (buyer restored a cart with already expired holds).
 * - The outcome dialogs for a partial or sold-out re-reservation, wherever it
 *   was triggered ("Reserving again reports what could not be held").
 * - The pending-order check: on load, on focus and just after the Pix
 *   deadline, reads the order the cart is waiting on (design D2).
 */
export function ReservationExpiryHost() {
  const router = useRouter();
  const transition = useOptionalTransition();
  const pathname = usePathname();
  const isCheckoutRoute = pathname === '/carrinho' || (pathname ? pathname.startsWith('/carrinho') : false);
  const { status, ttlSeconds, reserveAgain, lastOutcome, dismissOutcome, refresh, expiryReason } = useCartReservations();
  const itemCount = useCartStore((s) => s.items.length);
  const pendingOrder = useCartStore((s) => s.pendingOrder);
  const clearCart = useCartStore((s) => s.clearCart);
  const openCartDrawer = useCartStore((s) => s.openCartDrawer);
  const isPixScreenOpen = useIsPixScreenOpen();
  const [hasFailed, setHasFailed] = useState(false);
  // The failure belongs to that one attempt: once the cart is reserved (or
  // emptied) by any path, a later store outage must not reopen the dialog.
  if (hasFailed && status !== 'unreserved' && status !== 'unavailable') setHasFailed(false);

  // A failed "Reservar novamente" marks the store unavailable: keep the dialog
  // up with the retry message instead of letting that status close it.
  const isExpired = status === 'unreserved' || (hasFailed && status === 'unavailable');
  const isExpiryOpen =
    isCheckoutRoute && isExpired && itemCount > 0 && pendingOrder === null && !isPixScreenOpen && lastOutcome === null;
  const ttlMinutes = Math.max(1, Math.round(ttlSeconds / 60));

  // Outside checkout: if countdown hits zero while active on the page, smoothly open the cart drawer.
  // Returning days later (expiryReason === 'returned'): passive, do NOT open drawer or modal.
  const wasActiveExpiredRef = useRef(false);
  useEffect(() => {
    if (!isCheckoutRoute && isExpired && itemCount > 0 && pendingOrder === null && !isPixScreenOpen && expiryReason === 'expired') {
      if (!wasActiveExpiredRef.current) {
        openCartDrawer();
        wasActiveExpiredRef.current = true;
      }
    } else if (!isExpired) {
      wasActiveExpiredRef.current = false;
    }
  }, [isCheckoutRoute, isExpired, itemCount, pendingOrder, isPixScreenOpen, expiryReason, openCartDrawer]);

  const handleReserveAgain = async () => {
    const outcome = await reserveAgain();
    setHasFailed(outcome.kind === 'failed');
  };

  const handleEmptyCart = () => {
    setHasFailed(false);
    clearCart();
  };

  // --- pending order (design D2) ---

  const pendingOrderId = pendingOrder?.id ?? null;
  const pendingDeadline = pendingOrder ? pendingOrderDeadline(pendingOrder) : null;

  const checkPendingOrder = useCallback(async () => {
    const current = useCartStore.getState().pendingOrder;
    if (!current) return;
    const isPastGrace = Date.now() > pendingOrderDeadline(current) + PENDING_ORDER_GRACE_MS;
    try {
      const res = await axios.get(`/api/orders/${current.id}`);
      const { status, paymentExpiresAt } = res.data.data as { status: string; paymentExpiresAt?: string | null };
      // The server knows the Pix deadline even when the charge was issued
      // elsewhere (another tab or device): adopt it.
      if (paymentExpiresAt) useCartStore.getState().notePendingOrderDeadline(current.id, paymentExpiresAt);
      useCartStore.getState().resolvePendingOrder(current.id, status);
      // No Pix charge was ever issued, so nothing will ever cancel the order;
      // once the fallback window has passed, the cart stops waiting on it.
      if (status === 'AWAITING_PAYMENT' && !paymentExpiresAt && current.expiresAt === null && isPastGrace) {
        useCartStore.getState().clearPendingOrder();
      }
    } catch {
      // Unreadable (e.g. signed out): past its Pix deadline the order can't
      // still be awaiting payment, so let the cart go then.
      if (isPastGrace) useCartStore.getState().clearPendingOrder();
    }
  }, []);

  useEffect(() => {
    if (!pendingOrderId) return;
    void checkPendingOrder();
  }, [pendingOrderId, checkPendingOrder]);

  // While a page stays open: re-read just after the deadline (and retry
  // transiently failed/raced reads before the grace period ends), then once
  // the grace period is over (an unreadable order is let go only then).
  useEffect(() => {
    if (!pendingOrderId || pendingDeadline === null) return;
    const now = Date.now();
    const ids = DEADLINE_RECHECK_OFFSETS_MS
      .map((offset) => pendingDeadline + offset - now)
      .filter((delay) => delay > 0)
      .map((delay) => setTimeout(() => void checkPendingOrder(), delay));
    return () => ids.forEach(clearTimeout);
  }, [pendingOrderId, pendingDeadline, checkPendingOrder]);

  // The order took the stock while it was pending; once it lets the cart go,
  // re-read the holds so the expiry dialog sees the cart as it really is.
  const previousPendingId = useRef(pendingOrderId);
  useEffect(() => {
    if (previousPendingId.current && !pendingOrderId) void refresh();
    previousPendingId.current = pendingOrderId;
  }, [pendingOrderId, refresh]);

  // Another tab may have emptied the cart or settled the order.
  useEffect(() => {
    const onFocus = () => {
      void Promise.resolve(useCartStore.persist.rehydrate()).then(checkPendingOrder);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [checkPendingOrder]);

  return (
    <>
      <FeedbackModal
        isOpen={isExpiryOpen}
        dismissible={false}
        onClose={() => {}}
        title={
          expiryReason === 'expired'
            ? 'Infelizmente, o tempo do seu carrinho expirou'
            : 'Você tinha itens no seu carrinho'
        }
        message={
          expiryReason === 'expired'
            ? `Seguramos seus itens por ${ttlMinutes} ${ttlMinutes === 1 ? 'minuto' : 'minutos'} e eles voltaram ao estoque. Quer reservá-los de novo?`
            : 'A reserva deles acabou enquanto você estava fora. Quer reservá-los novamente para comprar?'
        }
        onConfirm={handleReserveAgain}
        confirmText="Reservar novamente"
        onCancel={handleEmptyCart}
        cancelText="Esvaziar carrinho"
        type="info"
      >
        {hasFailed && (
          <Typography variant="body" role="alert" color="inherit" className="text-error mt-2">
            Não foi possível reservar agora. Tente novamente.
          </Typography>
        )}
      </FeedbackModal>

      <FeedbackModal
        isOpen={isCheckoutRoute && lastOutcome?.kind === 'partial'}
        onClose={dismissOutcome}
        title="Alguns itens não estão mais disponíveis"
        onConfirm={dismissOutcome}
        confirmText="Continuar"
        type="info"
      >
        {lastOutcome?.kind === 'partial' && (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1">
              {lastOutcome.changes.map((change) => (
                <li key={change.productId}>
                  <Typography variant="body">{changeLine(change)}</Typography>
                </li>
              ))}
            </ul>
            <Typography variant="body">Reservamos o que ainda estava disponível.</Typography>
          </div>
        )}
      </FeedbackModal>

      <FeedbackModal
        isOpen={isCheckoutRoute && lastOutcome?.kind === 'soldOut'}
        onClose={dismissOutcome}
        title="Que pena, os produtos esgotaram"
        message="Todos os itens do seu carrinho foram reservados ou comprados por outras pessoas."
        onConfirm={() => {
          dismissOutcome();
          if (transition) {
            void transition.navigate('/');
          } else {
            router.push('/');
          }
        }}
        confirmText="Voltar para a loja"
        type="info"
      />
    </>
  );
}
