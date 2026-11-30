"use client";

import axios from 'axios';
import '@/lib/httpClient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { mapApiOrder } from '@/features/profile/data/mapApiOrder';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { apiErrorCode } from '@/lib/httpError';
import { appToast } from '@/lib/toast';
import { useCartStore } from '@/store/useCartStore';
import { rebuyOrder } from '../lib/rebuyOrder';
import { pendingOrderFromApiOrder, pendingOrderFromConflict, type PendingOrderInfo } from '../lib/pendingOrderInfo';

interface UsePendingOrderModalOptions {
  isAuthenticated: boolean;
  /** The checkout has something to buy: an empty cart has nothing to conflict with. */
  hasItems: boolean;
  navigateTo: (href: string) => Promise<unknown>;
}

/**
 * `checkout-pending-order-modal`: owns the "you already have an order awaiting payment" modal of the
 * checkout. It opens on entry (the store remembers an order, the server says it is still unpaid) and
 * when a submit is refused with `PENDING_ORDER_EXISTS`; the three actions are `pay`, `cancelAndMerge`
 * and `close`.
 */
export function usePendingOrderModal({ isAuthenticated, hasItems, navigateTo }: UsePendingOrderModalOptions) {
  const { pendingOrder, resolvePendingOrder, clearPendingOrder } = useCartStore();
  const [order, setOrder] = useState<PendingOrderInfo | null>(null);
  const { pending: isCancelling, run: runCancel } = useAsyncGuard();
  const checkedOrderId = useRef<string | null>(null);
  const pendingOrderId = pendingOrder?.id ?? null;

  // Entry: once per remembered order, so an order placed on this very page (its Pix modal is up) never re-prompts.
  useEffect(() => {
    if (!isAuthenticated || !hasItems || !pendingOrderId) return;
    if (checkedOrderId.current === pendingOrderId) return;
    checkedOrderId.current = pendingOrderId;
    let stale = false;
    void axios
      .get(`/api/orders/${pendingOrderId}`)
      .then((res) => {
        if (stale) return;
        const apiOrder = res.data.data;
        const info = pendingOrderFromApiOrder(apiOrder);
        if (info) setOrder(info);
        else resolvePendingOrder(pendingOrderId, apiOrder.status);
      })
      // Unknown state: no modal. The submit refusal (409) still catches a real pending order.
      .catch(() => {});
    return () => {
      stale = true;
      // Strict-mode / remount: look again rather than assume the answer was used.
      if (checkedOrderId.current === pendingOrderId) checkedOrderId.current = null;
    };
  }, [isAuthenticated, hasItems, pendingOrderId, resolvePendingOrder]);

  /** A refused submit: opens the modal and returns `true` when `err` is `PENDING_ORDER_EXISTS`. */
  const openFromConflict = useCallback((err: unknown): boolean => {
    const info = pendingOrderFromConflict(err);
    if (!info) return false;
    setOrder(info);
    return true;
  }, []);

  const close = useCallback(() => setOrder(null), []);

  const pay = useCallback(() => {
    if (!order) return;
    const target = `/perfil/pedidos/${order.id}`;
    void Promise.resolve(navigateTo(target)).finally(() => setOrder(null));
  }, [order, navigateTo]);

  const cancelAndMerge = useCallback(
    async () =>
      runCancel(async () => {
        if (!order) return;
        const orderId = order.id;
        try {
          await axios.post(`/api/orders/${orderId}/cancel`);
        } catch (err: unknown) {
          if (apiErrorCode(err) === 'ORDER_NOT_CANCELLABLE') {
            // Paid (or otherwise settled) while the modal was open: show it as it is now.
            setOrder(null);
            appToast.warning('Esse pedido já foi pago e não pode mais ser cancelado.');
            await navigateTo(`/perfil/pedidos/${orderId}`);
          } else {
            appToast.error('Não foi possível cancelar o pedido. Tente novamente.');
          }
          return;
        }
        // Cancelled: its lines join the cart through the same reservation path as "Comprar novamente".
        setOrder(null);
        try {
          const res = await axios.get(`/api/orders/${orderId}`);
          await rebuyOrder(orderId, mapApiOrder(res.data.data).products);
        } catch {
          clearPendingOrder();
          appToast.error('Pedido cancelado, mas não foi possível recolocar os itens no carrinho. Abra o pedido para comprar novamente.');
        }
      }),
    [order, runCancel, navigateTo, clearPendingOrder],
  );

  return { order, isCancelling, openFromConflict, pay, close, cancelAndMerge };
}
