import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/http-error';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { RadioGroup, RadioGroupItem } from '@/reusable/ui/radio-group';
import { useCartStore } from '@/store/useCartStore';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';

interface QuotedPromotion {
  promotionId: string | null;
  code: string | null;
  name: string;
  appliedAmount: number;
}

interface ShippingOption {
  serviceId: number;
  name: string;
  carrier: string | null;
  price: number;
  deliveryDays: number | null;
  deliveryRangeMin: number | null;
  deliveryRangeMax: number | null;
  estimated: boolean;
}

interface Quote {
  subtotal: number;
  shipping: number;
  shippingServiceId: number;
  shippingOptions: ShippingOption[];
  shippingEstimated: boolean;
  applied: QuotedPromotion[];
  discount: number;
  total: number;
}

interface OrderSummaryProps {
  onFinish: () => void;
  onOrderPlaced: (orderId: string) => void;
  isAuthenticated: boolean;
}

const formatPrice = (price: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price);

function deliveryEstimateLabel(option: ShippingOption): string | null {
  if (option.deliveryRangeMin != null && option.deliveryRangeMax != null) {
    return `${option.deliveryRangeMin}-${option.deliveryRangeMax} dias úteis`;
  }
  if (option.deliveryDays != null) return `${option.deliveryDays} dias úteis`;
  return null;
}

export function OrderSummary({ onFinish, onOrderPlaced, isAuthenticated }: OrderSummaryProps) {
  const { items, checkoutShippingCost, selectedAddressId } = useCartStore();
  const subtotal = items.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const [coupon, setCoupon] = useState('');
  const [couponCodes, setCouponCodes] = useState<string[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [isPlacing, setIsPlacing] = useState(false);
  const { pending: isApplyingCoupon, run: runApplyCoupon } = useAsyncGuard();
  const requestSeq = useRef(0);

  const canQuote = isAuthenticated && !!selectedAddressId && items.length > 0;

  const fetchQuote = useCallback(
    async (codes: string[], shippingServiceId?: number): Promise<Quote | null> => {
      if (!canQuote) return null;
      const seq = ++requestSeq.current;
      setIsQuoting(true);
      try {
        const res = await axios.post('/api/orders/quote', {
          addressId: selectedAddressId,
          couponCodes: codes,
          lines: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          shippingServiceId,
        });
        if (seq !== requestSeq.current) return null; // superseded by a newer request
        return res.data.data as Quote;
      } catch {
        return null;
      } finally {
        if (seq === requestSeq.current) setIsQuoting(false);
      }
    },
    [canQuote, selectedAddressId, items],
  );

  useEffect(() => {
    if (!canQuote) {
      // Resetting derived state when the inputs stop being quotable is an
      // approved effect use (synchronizing with props, not with an event).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuote(null);
      setSelectedServiceId(null);
      return;
    }
    fetchQuote(couponCodes, selectedServiceId ?? undefined).then((q) => {
      if (!q) return;
      setQuote(q);
      setSelectedServiceId(q.shippingServiceId);
    });
    // couponCodes/selectedServiceId are intentionally excluded — coupon and
    // shipping-selection handlers each manage their own quote round-trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, selectedAddressId, items]);

  // Single-fire: a second activation before the quote request resolves is a
  // no-op, so one click / Enter = one `/api/orders/quote`.
  const handleApplyCoupon = () =>
    runApplyCoupon(async () => {
      const code = coupon.trim();
      if (!code) return;
      if (couponCodes.some((c) => c.toLowerCase() === code.toLowerCase())) {
        appToast.warning('Este cupom já foi aplicado.');
        return;
      }
      if (!canQuote) {
        appToast.error('Selecione um endereço de entrega para aplicar um cupom.');
        return;
      }

      const trialCodes = [...couponCodes, code];
      const trial = await fetchQuote(trialCodes, selectedServiceId ?? undefined);
      const wasApplied = trial?.applied.some((p) => p.code?.toLowerCase() === code.toLowerCase());

      if (!trial || !wasApplied) {
        appToast.error('Cupom inválido ou expirado.');
        return;
      }

      setCouponCodes(trialCodes);
      setQuote(trial);
      setSelectedServiceId(trial.shippingServiceId);
      setCoupon('');
      appToast.success('Cupom aplicado com sucesso!');
    });

  const handleSelectShipping = async (value: string) => {
    const serviceId = Number(value);
    setSelectedServiceId(serviceId);
    const updated = await fetchQuote(couponCodes, serviceId);
    if (updated) setQuote(updated);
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
    setIsPlacing(true);
    try {
      const res = await axios.post('/api/orders', {
        addressId: selectedAddressId,
        couponCodes,
        lines: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        shippingServiceId: selectedServiceId ?? quote?.shippingServiceId,
      });
      onOrderPlaced(res.data.data.id);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao criar pedido.'));
    } finally {
      setIsPlacing(false);
    }
  };

  const displaySubtotal = quote?.subtotal ?? subtotal;
  const displayShipping = quote?.shipping ?? checkoutShippingCost ?? 0;
  const displayDiscount = quote?.discount ?? 0;
  const displayShippingEstimated = quote?.shippingEstimated ?? false;
  const displayTotal = quote?.total ?? (subtotal + displayShipping);

  return (
    <div className="flex flex-col gap-6 border border-outline rounded-[var(--radius)] p-4 lg:p-6 bg-surface h-full">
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
              handleApplyCoupon();
            }
          }}
          className="flex-1 h-10"
          variant="onLightBG"
        />
        <Button variant="subtleHighlight" onClick={handleApplyCoupon} disabled={isQuoting || isApplyingCoupon} isLoading={isApplyingCoupon} className="h-10 w-24 lg:w-32">Inserir</Button>
      </div>

      <div className="flex flex-col gap-3 border-t border-outline pt-4 flex-1">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <Typography variant="body" color="light-bg">Subtotal</Typography>
            <Typography variant="body" color="light-bg">{formatPrice(displaySubtotal)}</Typography>
          </div>
          <div className="flex flex-col gap-1">
            {items.map(item => (
              <div key={item.productId} className="flex justify-between opacity-60">
                <Typography variant="label" color="inherit" className="truncate pr-4 text-xs lg:text-sm">{item.name}</Typography>
                <Typography variant="label" color="inherit" className="whitespace-nowrap text-xs lg:text-sm">
                  {item.quantity} x {formatPrice(item.price)}
                </Typography>
              </div>
            ))}
          </div>
        </div>

        {quote && quote.shippingOptions.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Typography variant="body" color="light-bg">Frete</Typography>
            <RadioGroup
              value={String(selectedServiceId ?? quote.shippingServiceId)}
              onValueChange={handleSelectShipping}
              className="flex flex-col gap-2"
            >
              {quote.shippingOptions.map((option) => {
                const estimate = deliveryEstimateLabel(option);
                return (
                  <label
                    key={option.serviceId}
                    htmlFor={`shipping-option-${option.serviceId}`}
                    className="flex items-start gap-2 cursor-pointer"
                  >
                    <RadioGroupItem
                      id={`shipping-option-${option.serviceId}`}
                      aria-label={option.carrier ? `${option.carrier} — ${option.name}` : option.name}
                      value={String(option.serviceId)}
                      disabled={isQuoting}
                      className="mt-1"
                    />
                    <div className="flex flex-col flex-1">
                      <div className="flex justify-between">
                        <Typography variant="label" color="light-bg">
                          {option.carrier ? `${option.carrier} — ${option.name}` : option.name}
                        </Typography>
                        <Typography variant="label" color="light-bg" className="font-medium">
                          {formatPrice(option.price)}
                        </Typography>
                      </div>
                      {estimate && (
                        <Typography variant="label" color="light-bg" className="opacity-70 text-xs">
                          Entrega em {estimate}
                        </Typography>
                      )}
                    </div>
                  </label>
                );
              })}
            </RadioGroup>
            {displayShippingEstimated && (
              <Typography variant="label" color="light-bg" className="opacity-70 text-xs">
                Frete estimado — o valor pode mudar
              </Typography>
            )}
          </div>
        ) : (
          displayShipping > 0 && (
            <div className="flex justify-between">
              <Typography variant="body" color="light-bg">Frete</Typography>
              <Typography variant="body" color="light-bg">{formatPrice(displayShipping)}</Typography>
            </div>
          )
        )}

        {(quote?.applied ?? []).map(promo => (
          <div key={`${promo.promotionId ?? promo.code}-${promo.name}`} className="flex flex-col text-green-700">
            <div className="flex justify-between w-full">
              <Typography variant="label" color="inherit" className="text-sm lg:text-base max-w-[50%] break-words pr-2">
                {promo.code ? `Cupom ${promo.name}` : `Desconto ${promo.name}`}
              </Typography>
              <Typography variant="label" color="inherit" className="text-sm lg:text-base max-w-[50%] text-right">- {formatPrice(promo.appliedAmount)}</Typography>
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
            {formatPrice(displayTotal > 0 ? displayTotal : 0)}
          </Typography>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Typography variant="body" color="light-bg" className="text-center opacity-70">
          Pagamento somente no Pix à vista
        </Typography>
        <Button
          onClick={handlePlaceOrder}
          variant="main"
          size="lg"
          disabled={isPlacing || (isAuthenticated && (!selectedAddressId || items.length === 0))}
          isLoading={isPlacing}
        >
          {isAuthenticated ? 'Realizar Pagamento' : 'Crie sua conta para finalizar a compra'}
        </Button>
      </div>
    </div>
  );
}
