"use client";

import React from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, SearchX, XCircle } from 'lucide-react';
import { apiErrorCode, errorStatus } from '@/lib/httpError';
import { appToast } from '@/lib/toast';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { withReturnTo } from '@/lib/auth/returnTo';
import { PAID_ORDER_STATUSES } from '@/lib/constants/order-status';
import { PixPaymentPanel } from '@/features/checkout/components/PixPaymentPanel';
import { useCartStore } from '@/store/useCartStore';
import { rebuyOrder } from '@/features/checkout/lib/rebuyOrder';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { useOptionalTransition, useTransitionReady } from '@/reusable/providers/TransitionProvider';
import { OrderDetailsSection } from '../components/OrderDetailsSection';
import { CancelOrderDialog } from '../components/CancelOrderDialog';
import { PROFILE_PATHS } from '../components/ProfileSidebar';
import { mapApiOrder, ApiOrder } from '../data/mapApiOrder';
import { OrderData } from '../schemas/orders.schema';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; order: OrderData }
  | { kind: 'notFound' }
  | { kind: 'error' };

/** A one-line outcome under the order header: icon, heading, one sentence, an optional action. */
function PaymentOutcome({
  tone,
  title,
  children,
}: {
  tone: 'success' | 'error';
  title: string;
  children?: React.ReactNode;
}) {
  const Icon = tone === 'success' ? CheckCircle2 : XCircle;
  return (
    <section className="w-full flex flex-col sm:flex-row items-start sm:items-center gap-4 border border-umber rounded-[var(--radius)] px-5 py-4">
      <Icon className={tone === 'success' ? 'h-9 w-9 shrink-0 text-success' : 'h-9 w-9 shrink-0 text-error'} aria-hidden="true" />
      <div className="flex flex-col gap-1 flex-1">
        <Typography variant="h3" as="h2" color="light-bg">{title}</Typography>
        {children}
      </div>
    </section>
  );
}

/**
 * `/perfil/pedidos/<orderId>`: the order page (customer-order-lifecycle "The
 * profile order detail is the order page"). An order awaiting payment shows
 * its Pix payment inline; a paid one, the confirmation; a cancelled one, the
 * way back to the cart. An unknown id and another account's order get the same
 * not-found state — the API answers 404 for both (D5).
 */
export function ProfileOrderPage({ orderId }: { orderId: string }) {
  const router = useRouter();
  const transition = useOptionalTransition();
  const { logout } = useAuth();
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' });
  useTransitionReady(state.kind !== 'loading');

  const navigateTo = React.useCallback(
    (href: string) => {
      if (transition) {
        void transition.navigate(href);
      } else {
        router.push(href);
      }
    },
    [transition, router],
  );
  // A failed charge request shows a retry; each retry mounts a fresh panel.
  const [chargeFailed, setChargeFailed] = React.useState(false);
  const [panelKey, setPanelKey] = React.useState(0);
  // The deadline passed while the panel was on screen: it keeps its own
  // "O tempo para pagar acabou" state while the rest of the order refreshes.
  const [expiredInPlace, setExpiredInPlace] = React.useState(false);
  // The list page the buyer came from (`?page=&limit=`) rides along every way
  // back here or onward: the back arrow, a login return, a replacement order (D2).
  const listQuery = useSearchParams().toString();
  const withList = (path: string) => (listQuery ? `${path}?${listQuery}` : path);
  const here = withList(`${PROFILE_PATHS.orders}/${orderId}`);
  const backHref = withList(PROFILE_PATHS.orders);

  const load = React.useCallback(() => {
    axios.get(`/api/orders/${orderId}`)
      .then((res) => {
        const apiOrder = res.data.data as ApiOrder;
        // If the cart is waiting on this order: paid empties it, cancelled hands it back.
        useCartStore.getState().resolvePendingOrder(apiOrder.id, apiOrder.status);
        setState({ kind: 'loaded', order: mapApiOrder(apiOrder) });
      })
      .catch((err: unknown) => {
        const status = errorStatus(err);
        if (status === 401) {
          navigateTo(withReturnTo('/login', here));
        } else if (status === 404) {
          setState({ kind: 'notFound' });
        } else {
          setState({ kind: 'error' });
        }
      });
  }, [orderId, navigateTo, here]);

  React.useEffect(() => {
    // Data fetch; `load` only calls its own setter.
    load();
  }, [load]);

  const signInWithAnotherAccount = async () => {
    await logout();
    navigateTo(withReturnTo('/login', here));
  };

  // checkout-order-handoff "A cancelled order can be bought again": reserve the
  // order's lines into the cart (a line that can't be held is reported on
  // /carrinho), then open it. Single-fire, so a double click adds them once.
  const { pending: isRebuying, run: runRebuy } = useAsyncGuard();
  const buyAgain = () =>
    runRebuy(async () => {
      if (state.kind !== 'loaded') return;
      await rebuyOrder(state.order.id, state.order.products);
      navigateTo('/carrinho');
    });

  // checkout-pending-order-modal: the buyer cancels their own unpaid order (single-fire).
  const [isConfirmingCancel, setIsConfirmingCancel] = React.useState(false);
  const { pending: isCancelling, run: runCancel } = useAsyncGuard();
  const cancelOrder = () =>
    runCancel(async () => {
      try {
        await axios.post(`/api/orders/${orderId}/cancel`);
      } catch (err: unknown) {
        if (apiErrorCode(err) === 'ORDER_NOT_CANCELLABLE') {
          // Paid (or otherwise settled) while the dialog was open: show the order as it is now.
          setIsConfirmingCancel(false);
          appToast.warning('Esse pedido já foi pago e não pode mais ser cancelado aqui.');
          load();
        } else {
          appToast.error('Não foi possível cancelar o pedido. Tente novamente.');
        }
        return;
      }
      setIsConfirmingCancel(false);
      load();
    });

  if (state.kind === 'loading') {
    return (
      <Typography variant="body" color="light-bg" className="w-full text-center py-12">
        Carregando pedido...
      </Typography>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="w-full flex flex-col items-center justify-center py-12 gap-4">
        <Typography variant="body" color="light-bg">Não foi possível carregar este pedido.</Typography>
        <Button variant="outline" onClick={load}>Tentar novamente</Button>
      </div>
    );
  }

  if (state.kind === 'notFound') {
    return (
      <section className="w-full max-w-[520px] mx-auto flex flex-col items-center text-center gap-4 py-12">
        <SearchX className="h-12 w-12 text-umber" aria-hidden="true" />
        <Typography variant="h2" as="h2" color="light-bg">Pedido não encontrado</Typography>
        <Typography variant="body" color="light-bg">
          Não há um pedido com este número na sua conta. Ele pode pertencer a outra conta: entre com ela para vê-lo.
        </Typography>
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Button asChild variant="modal">
            <Link href={PROFILE_PATHS.orders}>Ver meus pedidos</Link>
          </Button>
          <Button variant="outline" onClick={signInWithAnotherAccount}>Entrar com outra conta</Button>
        </div>
      </section>
    );
  }

  const { order } = state;
  let payment: React.ReactNode = null;
  if (order.status === 'AWAITING_PAYMENT' && chargeFailed) {
    payment = (
      <section className="w-full flex flex-col items-center gap-3 border border-umber rounded-[var(--radius)] px-5 py-6 text-center">
        <Typography variant="body" color="light-bg">Não foi possível gerar o código Pix.</Typography>
        <Button
          variant="outline"
          onClick={() => {
            setChargeFailed(false);
            setPanelKey((k) => k + 1);
            load();
          }}
        >
          Tentar novamente
        </Button>
      </section>
    );
  } else if (order.status === 'AWAITING_PAYMENT' || (order.status === 'CANCELLED' && expiredInPlace)) {
    payment = (
      <>
      <PixPaymentPanel
        key={panelKey}
        orderId={order.id}
        mode="resume"
        variant="inline"
        showDeadline
        onConfirmed={load}
        onNewOrder={() => void buyAgain()}
        onExpired={() => {
          // The panel keeps its "O tempo para pagar acabou" screen while the rest
          // of the order refreshes; any other cancellation arrives through
          // onUnexpectedStatus and shows "Pedido cancelado".
          setExpiredInPlace(true);
          load();
        }}
        onChargeError={() => setChargeFailed(true)}
        onUnexpectedStatus={load}
      />
      {order.status === 'AWAITING_PAYMENT' && (
        <div className="w-full flex justify-center pt-4">
          <Button variant="outline" className="h-11 w-full max-w-sm border-error text-error-on-surface hover:bg-error hover:text-white" onClick={() => setIsConfirmingCancel(true)}>
            Cancelar pedido
          </Button>
        </div>
      )}
      </>
    );
  } else if (PAID_ORDER_STATUSES.includes(order.status)) {
    payment = (
      <PaymentOutcome tone="success" title="Pagamento confirmado">
        <Typography variant="body" color="light-bg" className="!text-sm">
          Recebemos seu Pix. Acompanhe abaixo cada etapa do envio.
        </Typography>
      </PaymentOutcome>
    );
  } else if (order.status === 'CANCELLED') {
    payment = (
      // The reason itself is in the totals card ("Razão do Cancelamento").
      <PaymentOutcome tone="error" title="Pedido cancelado">
        <Typography variant="body" color="light-bg" className="!text-sm">Você pode comprar os mesmos itens de novo.</Typography>
        <div className="pt-2">
          <Button variant="outline" size="sm" onClick={() => void buyAgain()} isLoading={isRebuying} disabled={isRebuying}>
            Comprar novamente
          </Button>
        </div>
      </PaymentOutcome>
    );
  }

  return (
    <>
      <OrderDetailsSection
        order={order}
        backHref={backHref}
        payment={payment}
        onViewReplacement={order.replacedByOrderId ? () => navigateTo(withList(`${PROFILE_PATHS.orders}/${order.replacedByOrderId}`)) : undefined}
      />
      <CancelOrderDialog
        isOpen={isConfirmingCancel && order.status === 'AWAITING_PAYMENT'}
        isCancelling={isCancelling}
        onConfirm={() => void cancelOrder()}
        onClose={() => setIsConfirmingCancel(false)}
      />
    </>
  );
}
