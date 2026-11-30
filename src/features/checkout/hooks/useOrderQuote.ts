"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { useCartStore } from '@/store/useCartStore';
import { useAsyncGuard } from '@/reusable/hooks/useAsyncGuard';
import { appToast } from '@/lib/toast';
import type { ShippingOption } from '../lib/freight';
import type { QuotedLine } from '../lib/priceChanges';

export interface QuotedPromotion {
  promotionId: string | null;
  code: string | null;
  name: string;
  appliedAmount: number;
}

export type CouponRejectionReason = 'MINIMUM_SUBTOTAL' | 'MINIMUM_QUANTITY' | 'USAGE_LIMIT' | 'EXPIRED';

/** A typed coupon the server knows but does not apply, and why. */
export interface QuotedRejection {
  code: string;
  reason: CouponRejectionReason;
  /** The unmet amount / quantity / limit; `null` for an expired coupon. */
  threshold: number | null;
}

export interface Quote {
  subtotal: number;
  shipping: number;
  shippingServiceId: number;
  shippingOptions: ShippingOption[];
  shippingEstimated: boolean;
  applied: QuotedPromotion[];
  rejected: QuotedRejection[];
  discount: number;
  total: number;
  /** The unit price the server charges per product. */
  lines?: QuotedLine[];
}

/**
 * The checkout's server quote (`POST /api/orders/quote`): subtotal, freight
 * options, coupons and total. Shared by the Entrega section and the order
 * summary so both show the same selection.
 */
export function useOrderQuote(isAuthenticated: boolean) {
  const { items, selectedAddressId } = useCartStore();
  const [couponCodes, setCouponCodes] = useState<string[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  // The automatic quote (address/cart change or retry) failed: payment stays
  // off and the summary offers "Tentar de novo" instead of a stale price.
  const [quoteFailed, setQuoteFailed] = useState(false);
  // Why a typed coupon is not applied (shown in a dialog until dismissed).
  const [couponNotices, setCouponNotices] = useState<QuotedRejection[]>([]);
  const { pending: isApplyingCoupon, run: runApplyCoupon } = useAsyncGuard();
  const requestSeq = useRef(0);

  const canQuote = isAuthenticated && !!selectedAddressId && items.length > 0;

  type QuoteOutcome = { quote: Quote } | { failed: true } | { superseded: true };

  const requestQuote = useCallback(
    async (codes: string[], shippingServiceId?: number): Promise<QuoteOutcome> => {
      if (!canQuote) return { superseded: true };
      const seq = ++requestSeq.current;
      setIsQuoting(true);
      try {
        const res = await axios.post('/api/orders/quote', {
          addressId: selectedAddressId,
          couponCodes: codes,
          lines: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          shippingServiceId,
        });
        if (seq !== requestSeq.current) return { superseded: true }; // a newer request owns the state
        return { quote: res.data.data as Quote };
      } catch {
        return seq === requestSeq.current ? { failed: true } : { superseded: true };
      } finally {
        if (seq === requestSeq.current) setIsQuoting(false);
      }
    },
    [canQuote, selectedAddressId, items],
  );

  const fetchQuote = useCallback(
    async (codes: string[], shippingServiceId?: number): Promise<Quote | null> => {
      const outcome = await requestQuote(codes, shippingServiceId);
      return 'quote' in outcome ? outcome.quote : null;
    },
    [requestQuote],
  );

  // A quote that owns the state may reject coupons the buyer had applied
  // (the cart no longer meets them): drop those codes and tell why.
  const dropRejectedCodes = useCallback((rejected: readonly QuotedRejection[]) => {
    if (rejected.length === 0) return;
    const dropped = new Set(rejected.map((r) => r.code.toLowerCase()));
    setCouponCodes((prev) => {
      const next = prev.filter((c) => !dropped.has(c.toLowerCase()));
      return next.length === prev.length ? prev : next;
    });
    setCouponNotices((prev) => [
      ...prev.filter((n) => !dropped.has(n.code.toLowerCase())),
      ...rejected,
    ]);
  }, []);

  const refreshQuote = useCallback(
    async (codes: string[], shippingServiceId?: number) => {
      setQuoteFailed(false);
      const outcome = await requestQuote(codes, shippingServiceId);
      if ('quote' in outcome) {
        setQuote(outcome.quote);
        setSelectedServiceId(outcome.quote.shippingServiceId);
        dropRejectedCodes(outcome.quote.rejected ?? []);
      } else if ('failed' in outcome) {
        setQuote(null);
        setQuoteFailed(true);
      }
    },
    [requestQuote, dropRejectedCodes],
  );

  useEffect(() => {
    if (!canQuote) {
      // Resetting derived state when the inputs stop being quotable is an
      // approved effect use (synchronizing with props, not with an event).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuote(null);
      setSelectedServiceId(null);
      setQuoteFailed(false);
      return;
    }
    void refreshQuote(couponCodes, selectedServiceId ?? undefined);
    // couponCodes/selectedServiceId are intentionally excluded — coupon and
    // shipping-selection handlers each manage their own quote round-trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, selectedAddressId, items]);

  // Single-fire: a second activation before the quote request resolves is a
  // no-op, so one click / Enter = one `/api/orders/quote`. Resolves `true` when applied.
  const applyCoupon = (rawCode: string) =>
    runApplyCoupon(async () => {
      const code = rawCode.trim();
      if (!code) return false;
      if (couponCodes.some((c) => c.toLowerCase() === code.toLowerCase())) {
        appToast.warning('Este cupom já foi aplicado.');
        return false;
      }
      if (!canQuote) {
        appToast.error('Selecione um endereço de entrega para aplicar um cupom.');
        return false;
      }

      const trialCodes = [...couponCodes, code];
      const trial = await fetchQuote(trialCodes, selectedServiceId ?? undefined);
      const wasApplied = trial?.applied.some((p) => p.code?.toLowerCase() === code.toLowerCase());

      const typedRejection = trial?.rejected?.find((r) => r.code.toLowerCase() === code.toLowerCase());

      if (!trial || !wasApplied) {
        if (typedRejection) setCouponNotices([typedRejection]);
        else appToast.error('Cupom inválido ou expirado.');
        return false;
      }

      setCouponCodes(trialCodes);
      dropRejectedCodes(trial.rejected ?? []);
      setQuote(trial);
      setSelectedServiceId(trial.shippingServiceId);
      appToast.success('Cupom aplicado com sucesso!');
      return true;
    });

  const selectShipping = async (serviceId: number) => {
    setSelectedServiceId(serviceId);
    const updated = await fetchQuote(couponCodes, serviceId);
    if (updated) {
      setQuote(updated);
      dropRejectedCodes(updated.rejected ?? []);
    }
  };

  const retryQuote = () => refreshQuote(couponCodes, selectedServiceId ?? undefined);

  // The server refused an order because the price moved and sent the fresh
  // quote: it replaces the one on screen (and wins over a quote in flight).
  const adoptQuote = (fresh: Quote) => {
    requestSeq.current += 1;
    setIsQuoting(false);
    setQuoteFailed(false);
    setQuote(fresh);
    setSelectedServiceId(fresh.shippingServiceId);
    dropRejectedCodes(fresh.rejected ?? []);
  };

  return {
    adoptQuote,
    quote,
    couponCodes,
    couponNotices,
    dismissCouponNotices: () => setCouponNotices([]),
    selectedServiceId,
    isQuoting,
    quoteFailed,
    retryQuote,
    isApplyingCoupon,
    applyCoupon,
    selectShipping,
  };
}

export type OrderQuoteState = ReturnType<typeof useOrderQuote>;
