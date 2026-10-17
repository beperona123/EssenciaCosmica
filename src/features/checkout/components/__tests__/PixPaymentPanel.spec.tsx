import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, renderHook, screen, waitFor, act } from '@testing-library/react';
import { PixPaymentPanel } from '../PixPaymentPanel';
import { PIX_EXPIRY_CANCELLATION_REASON as EXPIRY_REASON } from '@/lib/constants/order-status';
import { useCartStore } from '@/store/useCartStore';
import { useIsPixScreenOpen } from '../../hooks/usePixScreen';

/**
 * The inline Pix panel on the order page (`/perfil/pedidos/[id]`). The content
 * it shares with the checkout modal (amount, QR, copy, countdown, polling,
 * expiry) is covered through `PixModal.spec.tsx`; this spec covers what is
 * specific to the order page (pix-payment-screen, profile-routes-and-order-payment D3).
 */

jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), info: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));

const mockPost = axios.post as jest.Mock;
const mockGet = axios.get as jest.Mock;

const CHARGE = {
  id: 'ch_1',
  status: 'PENDING',
  brCode: '00020126BR-CODE',
  brCodeBase64: 'data:image/png;base64,AAAA',
  devMode: false,
  expiresAt: '2030-01-01T14:32:00.000Z',
  amount: 187.4,
  expiresInSeconds: 900,
};

beforeEach(() => {
  mockPost.mockReset();
  mockGet.mockReset();
  mockPost.mockResolvedValue({ data: { data: CHARGE } });
  mockGet.mockResolvedValue({ data: { data: { status: 'AWAITING_PAYMENT' } } });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PixPaymentPanel (inline, order page)', () => {
  it('is titled "Pedido aguardando pagamento", states the deadline, and offers no "Fechar e pagar depois"', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T14:20:00.000Z'));
    render(<PixPaymentPanel orderId="order-1" mode="resume" variant="inline" showDeadline onConfirmed={jest.fn()} onNewOrder={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByRole('heading', { name: 'Pedido aguardando pagamento' })).toBeInTheDocument();
    expect(screen.getByAltText('QR Code Pix')).toBeInTheDocument();
    const clock = new Date(CHARGE.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    expect(screen.getByText(`O código vale até ${clock}. Depois disso, o pedido é cancelado.`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fechar e pagar depois' })).not.toBeInTheDocument();
  });

  it('hands a confirmed payment to the page right away, with no "Abrindo seu pedido…" moment', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet.mockResolvedValue({ data: { data: { status: 'PAYMENT_APPROVED' } } });
    render(<PixPaymentPanel orderId="order-1" mode="resume" variant="inline" showDeadline onConfirmed={onConfirmed} onNewOrder={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4000); });

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('order-1'));
    expect(screen.queryByText('Abrindo seu pedido…')).not.toBeInTheDocument();
  });
  it('tells the page when the charge expired and the order was cancelled', async () => {
    jest.useFakeTimers();
    const onExpired = jest.fn();
    mockGet.mockResolvedValue({ data: { data: { status: 'CANCELLED', cancellationReason: EXPIRY_REASON } } });
    render(<PixPaymentPanel orderId="order-1" mode="resume" variant="inline" showDeadline onConfirmed={jest.fn()} onNewOrder={jest.fn()} onExpired={onExpired} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4000); });

    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
  });
  it('an order paid and then cancelled by the store is not an expired charge, and is handed back once', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T14:31:58.000Z'));
    const onExpired = jest.fn();
    const onUnexpectedStatus = jest.fn();
    mockGet.mockResolvedValue({ data: { data: { status: 'CANCELLED', cancellationReason: 'Cancelado pela loja' } } });
    render(<PixPaymentPanel orderId="order-1" mode="resume" variant="inline" showDeadline onConfirmed={jest.fn()} onNewOrder={jest.fn()} onExpired={onExpired} onUnexpectedStatus={onUnexpectedStatus} />);
    await act(async () => { await Promise.resolve(); });

    // Past the deadline (14:32:00): the at-deadline read sees it, then the 4s poll sees it again.
    await act(async () => { jest.advanceTimersByTime(3000); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { jest.advanceTimersByTime(4000); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(onUnexpectedStatus).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();
    expect(screen.queryByText('O tempo para pagar acabou')).not.toBeInTheDocument();
  });
});

describe('PixPaymentPanel — the cart waiting on this order (cart-stock-reservation)', () => {
  it("records the charge's deadline on the cart's pending order", async () => {
    useCartStore.setState({ pendingOrder: { id: 'order-1', placedAt: new Date().toISOString(), expiresAt: null, lines: [] } });
    render(<PixPaymentPanel orderId="order-1" onConfirmed={jest.fn()} onNewOrder={jest.fn()} />);

    await waitFor(() => expect(useCartStore.getState().pendingOrder?.expiresAt).toBe(CHARGE.expiresAt));
  });

  it('counts as an open Pix screen while mounted', () => {
    const open = renderHook(() => useIsPixScreenOpen());
    const { unmount } = render(<PixPaymentPanel orderId="order-1" onConfirmed={jest.fn()} onNewOrder={jest.fn()} />);
    open.rerender();
    expect(open.result.current).toBe(true);

    unmount();
    open.rerender();
    expect(open.result.current).toBe(false);
  });
});

describe('PixPaymentPanel — single charge request (pix-charge-single-request)', () => {
  // Test gap: PixPaymentPanel.spec.tsx previously rendered without <StrictMode>
  // and never asserted the POST call count, so the double mount effect in development
  // was invisible in unit tests while E2E only asserted DOM presentation.
  it('requests the charge once when rendered outside StrictMode', async () => {
    render(<PixPaymentPanel orderId="order-single-1" onConfirmed={jest.fn()} onNewOrder={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const chargeCalls = mockPost.mock.calls.filter(([url]) => url === '/api/orders/order-single-1/pix');
    expect(chargeCalls).toHaveLength(1);
  });

  it('requests the charge once when rendered inside React.StrictMode', async () => {
    render(
      <React.StrictMode>
        <PixPaymentPanel orderId="order-strict-1" onConfirmed={jest.fn()} onNewOrder={jest.fn()} />
      </React.StrictMode>
    );
    await act(async () => { await Promise.resolve(); });

    const chargeCalls = mockPost.mock.calls.filter(([url]) => url === '/api/orders/order-strict-1/pix');
    expect(chargeCalls).toHaveLength(1);
  });
});

