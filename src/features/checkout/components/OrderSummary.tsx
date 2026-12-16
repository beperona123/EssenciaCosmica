import React, { useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorCode, apiErrorMessage } from '@/lib/httpError';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Input } from '@/reusable/ui/input';
import { ReservationRing } from '@/reusable/ui/ReservationRing';
import { useCartStore, type PendingOrder } from '@/store/useCartStore';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';
import { useCartReservations } from '../hooks/useCartReservations';
import type { OrderQuoteState, Quote } from '../hooks/useOrderQuote';
import { couponRejectionMessage } from '../lib/couponNotice';
import { formatFreight, formatPrice } from '../lib/freight';
import { createAttemptKeyStore } from '../lib/idempotencyKey';
import { priceChanges, quotedUnitPrices } from '../lib/priceChanges';
import { PendingOrderNotice } from './PendingOrderNotice';
import { PriceChangeNotice } from './PriceChangeNotice';

function priceChangedQuote(err: unknown): Quote | null {
  const quote = (err as { response?: { data?: { details?: { quote?: unknown } } } } | undefined)?.response?.data?.details?.quote;
  return quote && typeof quote === 'object' ? (quote as Quote) : null;
}

interface OrderSummaryProps {
  quote: OrderQuoteState;
  onFinish: () => void;
  onOrderPlaced: (orderId: string, lines: PendingOrder['lines']) => void;
  // Retorna true quando o modal de pedido pendente tratou PENDING_ORDER_EXISTS, suprimindo o toast de erro
  onPendingOrderExists: (err: unknown) => boolean;
  isAuthenticated: boolean;
}

export function OrderSummary({ quote: quoteState, onFinish, onOrderPlaced, onPendingOrderExists, isAuthenticated }: OrderSummaryProps) {
  const { items, checkoutShippingCost, selectedAddressId } = useCartStore();
  const { status, secondsLeft, ttlSeconds, reserveAgain } = useCartReservations();
  const { pending: isReserving, run: runReserveAgain } = useAsyncGuard();
  const { quote, couponCodes, couponNotices, dismissCouponNotices, selectedServiceId, isQuoting, isApplyingCoupon, applyCoupon, quoteFailed, retryQuote, adoptQuote } = quoteState;
  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const unitPrices = quotedUnitPrices(quote?.lines);
  const changes = priceChanges(items, quote?.lines);

  const [coupon, setCoupon] = useState('');
  const { pending: isPlacing, run: runPlace } = useAsyncGuard();
  const attemptKeyRef = useRef(createAttemptKeyStore());

  const isUnreserved = status === 'unreserved' || status === 'unavailable';
  // Exige cotação do servidor antes de exibir totais ou liberar pagamento (sem fallback client-side)
  const canQuote = isAuthenticated && Boolean(selectedAddressId) && items.length > 0;
  const isAwaitingQuote = canQuote && (isQuoting || !quote);

  const handleApplyCoupon = async () => {
    if (await applyCoupon(coupon)) setCoupon('');
  };

  const handlePlaceOrder = async () => {
    if (!isAuthenticated) {
      onFinish();
      return;
    }
    if (!selectedAddressId) {
      appToast.error('Selecione um endereço de entrega.');
      return;
    }
    if (!quote) return;
    const lines = items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
    // Disparo único para ignorar cliques duplicados enquanto o pedido está em voo
    await runPlace(async () => {
      try {
        const payload = {
          addressId: selectedAddressId,
          couponCodes,
          lines,
          shippingServiceId: selectedServiceId ?? quote.shippingServiceId,
          // Total exibido e confirmado; o servidor recusa se divergir (409 PRICE_CHANGED)
          expectedTotal: quote.total,
        };
        const idempotencyKey = attemptKeyRef.current.getKey(JSON.stringify(payload));
        const res = await axios.post('/api/orders', payload, {
          headers: { 'Idempotency-Key': idempotencyKey },
        });
        attemptKeyRef.current.reset();
        onOrderPlaced(res.data.data.id, lines);
      } catch (err: unknown) {
        const refreshed = apiErrorCode(err) === 'PRICE_CHANGED' ? priceChangedQuote(err) : null;
        if (refreshed) {
          // Pedido não criado: adota a cotação atualizada e aguarda nova confirmação do comprador
          adoptQuote(refreshed);
          appToast.warning(apiErrorMessage(err, 'O preço mudou. Confira o novo total antes de pagar.'));
        } else if (!onPendingOrderExists(err)) {
          appToast.error(apiErrorMessage(err, 'Erro ao criar pedido.'));
        }
      }
    });
  };

  const CALCULATING = 'calculando…';
  const displaySubtotal = quote?.subtotal ?? subtotal;
  const displayShipping = quote ? quote.shipping : checkoutShippingCost;
  const displayDiscount = quote?.discount ?? 0;
  const displayTotal = quote?.total ?? (subtotal + (displayShipping ?? 0));

  return (
    <div className="flex flex-col gap-6 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-transparent">
      <Typography variant="h2" color="light-bg">
        Resumo do Pedido
      </Typography>

      <div className="flex gap-2 items-center">
        <Input
          placeholder="Cupom de desconto"
          value={coupon}
          onChange={(e) => setCoupon(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleApplyCoupon();
            }
          }}
          className="flex-1 h-10"
          variant="onLightBG"
        />
        <Button variant="subtleHighlight" onClick={() => void handleApplyCoupon()} disabled={isQuoting || isApplyingCoupon} isLoading={isApplyingCoupon} className="h-10 w-24 lg:w-32">Inserir</Button>
      </div>

      <div className="flex flex-col gap-3 border-t border-outline pt-4">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Subtotal</Typography>
            <Typography variant="body" color="light-bg">{formatPrice(displaySubtotal)}</Typography>
          </div>
          <div className="flex flex-col gap-1">
            {items.map(item => (
              <div key={item.productId} className="flex justify-between text-umber">
                <Typography variant="body" color="inherit" className="truncate pr-4 !text-xs lg:!text-sm">{item.name}</Typography>
                <Typography variant="body" color="inherit" className="whitespace-nowrap !text-xs lg:!text-sm">
                  {item.quantity} x {formatPrice(unitPrices[item.productId] ?? item.price)}
                </Typography>
              </div>
            ))}
          </div>
          <PriceChangeNotice changes={changes} />
        </div>

        {isAwaitingQuote ? (
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Frete</Typography>
            <Typography variant="body" color="light-bg">{CALCULATING}</Typography>
          </div>
        ) : displayShipping != null && (quote || displayShipping > 0) && (
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Frete</Typography>
            <Typography
              variant="body"
              color={displayShipping === 0 ? 'inherit' : 'light-bg'}
              className={displayShipping === 0 ? 'text-success font-medium' : undefined}
            >
              {formatFreight(displayShipping)}
            </Typography>
          </div>
        )}

        {(quote?.applied ?? []).map(promo => (
          <div key={`${promo.promotionId ?? promo.code}-${promo.name}`} className="flex flex-col text-green-700">
            <div className="flex justify-between w-full">
              <Typography variant="body" color="inherit" className="!text-sm lg:!text-base max-w-[50%] break-words pr-2">
                {promo.code ? `Cupom ${promo.code}` : `Desconto ${promo.name}`}
              </Typography>
              <Typography variant="body" color="inherit" className="!text-sm lg:!text-base max-w-[50%] text-right">- {formatPrice(promo.appliedAmount)}</Typography>
            </div>
          </div>
        ))}
        {displayDiscount > 0 && (
          <div className="flex justify-between font-medium">
            <Typography variant="body" color="light-bg">Desconto total</Typography>
            <Typography variant="body" color="light-bg">- {formatPrice(displayDiscount)}</Typography>
          </div>
        )}
      </div>

      <div className="border-t border-outline pt-4 flex flex-col">
        <div className="flex justify-between items-center">
          <Typography variant="body" className="font-bold text-black">Total</Typography>
          <Typography variant="body" className="font-bold text-black text-base lg:text-2xl">
            {isAwaitingQuote ? CALCULATING : formatPrice(displayTotal > 0 ? displayTotal : 0)}
          </Typography>
        </div>
        {canQuote && quoteFailed && !isQuoting && (
          <div role="alert" className="flex items-center justify-between gap-2 pt-2">
            <Typography variant="body" color="light-bg" className="!text-sm">
              Não foi possível calcular o frete.
            </Typography>
            <Button variant="outline" size="sm" onClick={() => void retryQuote()}>
              Tentar de novo
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Typography variant="body" color="light-bg" className="text-center">
            Pagamento somente no Pix à vista
          </Typography>
          <Button
            onClick={handlePlaceOrder}
            variant="main"
            size="lg"
            disabled={isPlacing || (isAuthenticated && (!selectedAddressId || items.length === 0 || isUnreserved || isAwaitingQuote))}
            isLoading={isPlacing}
          >
            {!isAuthenticated
              ? 'Crie sua conta para finalizar a compra'
              : isAwaitingQuote && !quoteFailed
                ? 'Calculando frete…'
                : 'Realizar Pagamento'}
          </Button>
        </div>
        <ReservationRing
          status={status}
          secondsLeft={secondsLeft}
          ttlSeconds={ttlSeconds}
          onReserveAgain={() => void runReserveAgain(reserveAgain)}
          isReserving={isReserving}
        />
        <PendingOrderNotice />
      </div>
      <FeedbackModal
        isOpen={couponNotices.length > 0}
        onClose={dismissCouponNotices}
        onConfirm={dismissCouponNotices}
        title="Cupom não aplicado"
        type="info"
        confirmText="Entendi"
        message={
          <span className="flex flex-col gap-2">
            {couponNotices.map((notice) => (
              <span key={notice.code}>{couponRejectionMessage(notice)}</span>
            ))}
          </span>
        }
      />
    </div>
  );
}
