"use client";

import axios from 'axios';
import '@/lib/httpClient';
import React, { useState } from 'react';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { CartItemList } from '../components/CartItemList';
import { ShippingCalculator } from '../components/ShippingCalculator';
import { ShippingOptions } from '../components/ShippingOptions';
import { OrderSummary } from '../components/OrderSummary';
import { PixModal } from '../components/PixModal';
import { PendingOrderNotice } from '../components/PendingOrderNotice';
import { PendingOrderDialog } from '../components/PendingOrderDialog';
import { usePendingOrderModal } from '../hooks/usePendingOrderModal';
import { rebuyOrder } from '../lib/rebuyOrder';
import { mapApiOrder } from '@/features/profile/data/mapApiOrder';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';
import { AddressSelector } from '../components/AddressSelector';
import { useCartReservations } from '../hooks/useCartReservations';
import { useOrderQuote } from '../hooks/useOrderQuote';
import { quotedUnitPrices } from '../lib/priceChanges';
import { useCartStore, type PendingOrder } from '@/store/useCartStore';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useOptionalTransition, useTransitionReady } from '@/reusable/providers/TransitionProvider';
import { useRouter } from 'next/navigation';

export function CartPage() {
  const { items, setIsCheckoutFlow, setPendingOrder, clearPendingOrder, resolvePendingOrder } = useCartStore();
  const { isAuthenticated } = useAuth();
  const { status: reservationStatus, refresh } = useCartReservations();
  const quote = useOrderQuote(isAuthenticated);
  const router = useRouter();
  const transition = useOptionalTransition();
  const [pixOrderId, setPixOrderId] = useState<string | null>(null);
  const [isClosingPix, setIsClosingPix] = useState(false);
  // True once the buyer left for the order page with the Pix modal open.
  const [hasLeftForOrder, setHasLeftForOrder] = useState(false);

  useTransitionReady(reservationStatus !== 'loading');

  // Leaving for the order page unmounts the Pix modal instead of closing it.
  // With `cacheComponents`, Next keeps this route alive in a hidden <Activity>,
  // where effects (and so the modal's exit animation) never run: a closing
  // modal would stay mounted and come back, stale, when the buyer returns to
  // /carrinho. It goes once the rising curtain has covered the page (before that, the
  // emptied cart would show under it), and stays gone until a new order opens it.
  const isPixModalMounted = !hasLeftForOrder && !(isClosingPix && transition?.isCurtainCovered);

  const navigateTo = (href: string) =>
    transition ? transition.navigate(href) : Promise.resolve(router.push(href));

  const isEmpty = items.length === 0;

  // checkout-pending-order-modal: an order awaiting payment must be paid or cancelled before another is placed.
  const pendingModal = usePendingOrderModal({ isAuthenticated, hasItems: !isEmpty, navigateTo });

  const handleNotAuthenticated = () => {
    setIsCheckoutFlow(true);
    void navigateTo('/cadastro');
  };

  // checkout-order-handoff: the order took its lines (and their stock) out of
  // the cart; anything else stays, and the cart is free for a new purchase.
  const handleOrderPlaced = (orderId: string, lines: PendingOrder['lines']) => {
    setPendingOrder(orderId, lines);
    setHasLeftForOrder(false);
    setPixOrderId(orderId);
    void refresh();
  };

  // "Fazer novo pedido" on an expired charge: the order was cancelled at its
  // deadline and its lines already left the cart, so buy them again
  // (checkout-order-handoff "A cancelled order can be bought again").
  const { run: runNewOrder } = useAsyncGuard();
  const handleNewOrder = () =>
    void runNewOrder(async () => {
      const orderId = pixOrderId;
      setPixOrderId(null);
      if (!orderId) return;
      try {
        const res = await axios.get(`/api/orders/${orderId}`);
        await rebuyOrder(orderId, mapApiOrder(res.data.data).products);
      } catch {
        clearPendingOrder();
        appToast.error('Não foi possível recolocar os itens no carrinho. Abra o pedido para comprar novamente.');
      }
    });

  // Opens the order page with the Pix modal still up as pending feedback, until
  // the transition overlay takes over or the page is ready; then the modal is
  // unmounted (see `isPixModalMounted`).
  const leaveForOrder = async (orderId: string) => {
    setIsClosingPix(true);
    try {
      await navigateTo(`/perfil/pedidos/${orderId}`);
    } finally {
      setHasLeftForOrder(true);
      setPixOrderId(null);
      setIsClosingPix(false);
    }
  };

  const handlePaymentConfirmed = (orderId: string) => {
    // Removes the ordered lines; anything added meanwhile in another tab stays.
    resolvePendingOrder(orderId, 'PAYMENT_APPROVED');
    if (isClosingPix) return;
    void leaveForOrder(orderId);
  };

  // "Fechar e pagar depois" (or Escape): the same exit, once.
  const handlePayLater = () => {
    const orderId = pixOrderId;
    if (!orderId || isClosingPix) return;
    void leaveForOrder(orderId);
  };

  return (
    <main className="min-h-screen relative">
      <PublicHeader />

      <div className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8">
        <Typography variant="h1" color="light-bg">
          Meu Carrinho
        </Typography>
        {isEmpty ? (
          <div className="flex flex-col w-full h-full items-center justify-center py-12 gap-6 px-page-margin border-t border-outline">
            <Typography variant="h4" color="light-bg" className="font-headline">
              Você não tem nenhum produto no carrinho. Confira nossa lista de produtos.
            </Typography>
            <Link href="/">
              <Button size="lg">Voltar aos produtos</Button>
            </Link>
            <PendingOrderNotice />
          </div>
        ) : (
          <div className="w-full px-page-margin border-t border-outline  py-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 flex flex-col gap-8">
              <CartItemList quotedUnitPrices={quotedUnitPrices(quote.quote?.lines)} />

              <div className="w-full">
                {isAuthenticated ? (
                  <div className="flex flex-col gap-8">
                    <div className="flex flex-col gap-4">
                      <Typography variant="h2" color="light-bg">Endereço de Entrega</Typography>
                      <AddressSelector />
                    </div>
                    <ShippingOptions quote={quote} />
                  </div>
                ) : (
                  <ShippingCalculator />
                )}
              </div>
            </div>

            <div className="lg:col-span-1 self-start lg:sticky lg:top-32">
              <OrderSummary
                quote={quote}
                onFinish={handleNotAuthenticated}
                onOrderPlaced={handleOrderPlaced}
                onPendingOrderExists={pendingModal.openFromConflict}
                isAuthenticated={isAuthenticated}
              />
            </div>
          </div>
        )}
      </div>

      <PendingOrderDialog
        order={pendingModal.order}
        isCancelling={pendingModal.isCancelling}
        onPay={pendingModal.pay}
        onCancelAndMerge={() => void pendingModal.cancelAndMerge()}
        onClose={pendingModal.close}
      />

      {isPixModalMounted && (
        <PixModal
          orderId={pixOrderId}
          mode="new"
          isClosing={isClosingPix}
          onClose={handlePayLater}
          onNewOrder={handleNewOrder}
          onConfirmed={handlePaymentConfirmed}
        />
      )}
    </main>
  );
}
