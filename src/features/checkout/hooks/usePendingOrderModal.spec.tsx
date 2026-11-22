import axios from 'axios';
import { renderHook, act, waitFor } from '@testing-library/react';
import { usePendingOrderModal } from './usePendingOrderModal';
import { useCartStore } from '@/store/useCartStore';

jest.mock('axios');
jest.mock('@/store/useCartStore');
const mockRebuy = jest.fn().mockResolvedValue({ kind: 'full' });
jest.mock('../lib/rebuyOrder', () => ({ rebuyOrder: (...args: unknown[]) => mockRebuy(...args) }));
const toastError = jest.fn();
const toastWarning = jest.fn();
jest.mock('@/lib/toast', () => ({ appToast: { error: (m: string) => toastError(m), warning: (m: string) => toastWarning(m) } }));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const resolvePendingOrder = jest.fn();
const clearPendingOrder = jest.fn();
const navigateTo = jest.fn().mockResolvedValue(undefined);

const ORDER_ID = 'order-1';
const apiOrder = (status: string) => ({
  data: {
    data: {
      id: ORDER_ID,
      status,
      total: '92.00',
      subtotal: '80.00',
      shipping: '12.00',
      createdAt: '2026-11-22T20:00:00.000Z',
      paymentExpiresAt: '2026-11-22T20:30:00.000Z',
      orderItems: [{ productId: 'p1', productName: 'Mistura', productCategory: 'Óleo', quantity: 2, price: '40.00' }],
      promotions: [],
    },
  },
});

function conflict(extra: Record<string, unknown> = {}) {
  return {
    isAxiosError: true,
    response: { status: 409, data: { code: 'PENDING_ORDER_EXISTS', details: { orderId: ORDER_ID, total: 92, payBy: '2026-11-22T20:30:00.000Z', ...extra } } },
  };
}

function setStore(pendingOrder: { id: string } | null) {
  (useCartStore as unknown as jest.Mock).mockReturnValue({ pendingOrder, resolvePendingOrder, clearPendingOrder });
}

function setup(overrides: Partial<Parameters<typeof usePendingOrderModal>[0]> = {}) {
  return renderHook(() => usePendingOrderModal({ isAuthenticated: true, hasItems: true, navigateTo, ...overrides }));
}

beforeEach(() => {
  jest.clearAllMocks();
  setStore({ id: ORDER_ID });
});

describe('usePendingOrderModal — checkout entry', () => {
  it('opens for an order still awaiting payment', async () => {
    mockedAxios.get.mockResolvedValue(apiOrder('AWAITING_PAYMENT'));
    const { result } = setup();
    await waitFor(() => expect(result.current.order).toEqual({ id: ORDER_ID, total: 92, payBy: '2026-11-22T20:30:00.000Z' }));
  });

  it('stays closed and forgets an order that is no longer awaiting payment', async () => {
    mockedAxios.get.mockResolvedValue(apiOrder('CANCELLED'));
    const { result } = setup();
    await waitFor(() => expect(resolvePendingOrder).toHaveBeenCalledWith(ORDER_ID, 'CANCELLED'));
    expect(result.current.order).toBeNull();
  });

  it.each([
    ['without a pending order', { pendingOrder: null }],
    ['for a guest', { isAuthenticated: false }],
    ['with an empty cart', { hasItems: false }],
  ])('does not look the order up %s', async (_label, override) => {
    if ('pendingOrder' in override) setStore(null);
    setup(override as Partial<Parameters<typeof usePendingOrderModal>[0]>);
    await act(async () => {});
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('ignores a late answer after the page is left', async () => {
    let resolveGet: (v: unknown) => void = () => {};
    mockedAxios.get.mockReturnValue(new Promise((r) => { resolveGet = r; }) as never);
    const { result, unmount } = setup();
    unmount();
    await act(async () => resolveGet(apiOrder('AWAITING_PAYMENT')));
    expect(result.current.order).toBeNull();
  });
});

describe('usePendingOrderModal — refused submit', () => {
  it('opens from the 409 details and reports it handled', () => {
    mockedAxios.get.mockResolvedValue(apiOrder('PAYMENT_APPROVED'));
    const { result } = setup({ isAuthenticated: false });
    let handled = false;
    act(() => { handled = result.current.openFromConflict(conflict()); });
    expect(handled).toBe(true);
    expect(result.current.order).toEqual({ id: ORDER_ID, total: 92, payBy: '2026-11-22T20:30:00.000Z' });
  });

  it('leaves any other error alone', () => {
    const { result } = setup({ isAuthenticated: false });
    let handled = true;
    act(() => { handled = result.current.openFromConflict({ response: { status: 500, data: { code: 'INTERNAL' } } }); });
    expect(handled).toBe(false);
    expect(result.current.order).toBeNull();
  });
});

describe('usePendingOrderModal — actions', () => {
  async function opened() {
    mockedAxios.get.mockResolvedValue(apiOrder('AWAITING_PAYMENT'));
    const hook = setup();
    await waitFor(() => expect(hook.result.current.order).not.toBeNull());
    mockedAxios.get.mockClear();
    return hook;
  }

  it('"pay" opens that order\'s page, leaving the cart alone', async () => {
    const { result } = await opened();
    await act(async () => { result.current.pay(); });
    expect(navigateTo).toHaveBeenCalledWith(`/perfil/pedidos/${ORDER_ID}`);
    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(mockRebuy).not.toHaveBeenCalled();
  });

  it('"close" changes nothing', async () => {
    const { result } = await opened();
    act(() => result.current.close());
    expect(result.current.order).toBeNull();
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  it('cancel and merge cancels once, then buys the lines again into the cart', async () => {
    const { result } = await opened();
    mockedAxios.post.mockResolvedValue({ data: { data: { id: ORDER_ID, status: 'CANCELLED' } } });
    mockedAxios.get.mockResolvedValue(apiOrder('CANCELLED'));
    await act(async () => {
      void result.current.cancelAndMerge();
      void result.current.cancelAndMerge();
    });
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(mockedAxios.post).toHaveBeenCalledWith(`/api/orders/${ORDER_ID}/cancel`);
    expect(mockRebuy).toHaveBeenCalledTimes(1);
    expect(mockRebuy.mock.calls[0][0]).toBe(ORDER_ID);
    expect(result.current.order).toBeNull();
    expect(result.current.isCancelling).toBe(false);
  });

  it('an order paid meanwhile is not cancelled: tells the buyer and opens it', async () => {
    const { result } = await opened();
    mockedAxios.post.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { code: 'ORDER_NOT_CANCELLABLE', error: 'x' } } });
    await act(async () => { await result.current.cancelAndMerge(); });
    expect(mockRebuy).not.toHaveBeenCalled();
    expect(toastWarning).toHaveBeenCalledWith(expect.stringMatching(/já foi pago/i));
    expect(navigateTo).toHaveBeenCalledWith(`/perfil/pedidos/${ORDER_ID}`);
    expect(result.current.order).toBeNull();
  });

  it('a failed cancel keeps the modal open and can be tried again', async () => {
    const { result } = await opened();
    mockedAxios.post.mockRejectedValueOnce({ isAxiosError: true, response: { status: 500, data: { code: 'INTERNAL' } } });
    await act(async () => { await result.current.cancelAndMerge(); });
    expect(toastError).toHaveBeenCalled();
    expect(result.current.order).not.toBeNull();
    expect(result.current.isCancelling).toBe(false);

    mockedAxios.post.mockResolvedValueOnce({ data: { data: { id: ORDER_ID, status: 'CANCELLED' } } });
    mockedAxios.get.mockResolvedValue(apiOrder('CANCELLED'));
    await act(async () => { await result.current.cancelAndMerge(); });
    expect(mockRebuy).toHaveBeenCalledTimes(1);
    expect(result.current.order).toBeNull();
  });

  it('if the lines cannot be read after the cancel, the buyer is pointed to the order page', async () => {
    const { result } = await opened();
    mockedAxios.post.mockResolvedValue({ data: { data: { id: ORDER_ID, status: 'CANCELLED' } } });
    mockedAxios.get.mockRejectedValue(new Error('offline'));
    await act(async () => { await result.current.cancelAndMerge(); });
    expect(clearPendingOrder).toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Abra o pedido/));
    expect(result.current.order).toBeNull();
  });
});
