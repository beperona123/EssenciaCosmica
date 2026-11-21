import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { useOrderQuote, type Quote } from './useOrderQuote';
import { useCartStore } from '@/store/useCartStore';
import { appToast } from '@/lib/toast';

jest.mock('@/lib/toast', () => ({
  appToast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

const mockPost = axios.post as jest.Mock;

const OPTION = { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 10, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false };
const LINE = (productId: string, quantity: number) => ({ productId, name: productId, category: 'c', image: 'i', price: 100, quantity });

function quoteOf(over: Partial<Quote> = {}): Quote {
  return {
    subtotal: 100, shipping: 10, shippingServiceId: 1, shippingOptions: [OPTION], shippingEstimated: false,
    applied: [], rejected: [], discount: 0, total: 110, ...over,
  };
}
const APPLIED = { promotionId: 'p1', code: 'MIN400', name: 'Cupom 20%', appliedAmount: 20 };
const REJECTED = { code: 'MIN400', reason: 'MINIMUM_SUBTOTAL' as const, threshold: 400 };

function ok(q: Quote) {
  return Promise.resolve({ data: { data: q } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPost.mockReset();
  useCartStore.setState({ items: [LINE('a', 1)], selectedAddressId: 'addr-1' });
});

async function mountWithCoupon() {
  mockPost.mockImplementation((_url: string, body: { couponCodes: string[] }) =>
    ok(body.couponCodes.length ? quoteOf({ applied: [APPLIED], discount: 20, total: 90 }) : quoteOf()),
  );
  const hook = renderHook(() => useOrderQuote(true));
  await waitFor(() => expect(hook.result.current.quote).not.toBeNull());
  let applied: boolean | undefined = false;
  await act(async () => { applied = await hook.result.current.applyCoupon('min400'); });
  expect(applied).toBe(true);
  expect(hook.result.current.couponCodes).toEqual(['min400']);
  return hook;
}

describe('useOrderQuote — rejected coupons (checkout-coupon-feedback)', () => {
  it('drops a coupon the refreshed quote rejects and exposes the reason', async () => {
    const hook = await mountWithCoupon();
    mockPost.mockImplementation(() => ok(quoteOf({ rejected: [REJECTED] })));

    act(() => { useCartStore.setState({ items: [LINE('a', 1), LINE('b', 1)] }); });

    await waitFor(() => expect(hook.result.current.couponCodes).toEqual([]));
    expect(hook.result.current.couponNotices).toEqual([REJECTED]);

    act(() => hook.result.current.dismissCouponNotices());
    expect(hook.result.current.couponNotices).toEqual([]);
  });

  it('keeps the coupon when the rejection comes from a quote superseded by a newer one', async () => {
    const hook = await mountWithCoupon();
    const callsBefore = mockPost.mock.calls.length;
    let resolveStale: (v: unknown) => void = () => {};
    mockPost
      .mockImplementationOnce(() => new Promise((resolve) => { resolveStale = resolve; }))
      .mockImplementationOnce(() => ok(quoteOf({ applied: [APPLIED], discount: 20, total: 90 })));

    act(() => { useCartStore.setState({ items: [LINE('a', 1), LINE('b', 1)] }); });
    act(() => { useCartStore.setState({ items: [LINE('a', 1), LINE('b', 1), LINE('c', 1)] }); });
    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(callsBefore + 2));
    await act(async () => { resolveStale({ data: { data: quoteOf({ rejected: [REJECTED] }) } }); });

    expect(hook.result.current.couponCodes).toEqual(['min400']);
    expect(hook.result.current.couponNotices).toEqual([]);
    expect(hook.result.current.quote?.applied).toHaveLength(1);
  });

  it('explains a typed coupon that exists but does not apply, instead of the generic error', async () => {
    mockPost.mockImplementation((_url: string, body: { couponCodes: string[] }) =>
      ok(body.couponCodes.length ? quoteOf({ rejected: [REJECTED] }) : quoteOf()),
    );
    const hook = renderHook(() => useOrderQuote(true));
    await waitFor(() => expect(hook.result.current.quote).not.toBeNull());

    let applied: boolean | undefined = true;
    await act(async () => { applied = await hook.result.current.applyCoupon('MIN400'); });

    expect(applied).toBe(false);
    expect(hook.result.current.couponCodes).toEqual([]);
    expect(hook.result.current.couponNotices).toEqual([REJECTED]);
    expect(appToast.error).not.toHaveBeenCalled();
  });

  it('keeps the generic message for a code the server does not report', async () => {
    mockPost.mockImplementation(() => ok(quoteOf()));
    const hook = renderHook(() => useOrderQuote(true));
    await waitFor(() => expect(hook.result.current.quote).not.toBeNull());

    await act(async () => { await hook.result.current.applyCoupon('NAOEXISTE'); });

    expect(hook.result.current.couponNotices).toEqual([]);
    expect(appToast.error).toHaveBeenCalledWith('Cupom inválido ou expirado.');
  });
});
