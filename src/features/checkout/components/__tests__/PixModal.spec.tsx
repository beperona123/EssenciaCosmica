import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { PixModal } from '../PixModal';

const toastError = jest.fn();
const toastInfo = jest.fn();
jest.mock('@/lib/toast', () => ({
  appToast: {
    error: (m: string) => toastError(m),
    info: (m: string) => toastInfo(m),
    success: jest.fn(),
    warning: jest.fn(),
  },
}));

const mockPost = axios.post as jest.Mock;
const mockGet = axios.get as jest.Mock;

const CHARGE = {
  id: 'ch_1',
  status: 'PENDING',
  brCode: '00020126BR-CODE',
  brCodeBase64: 'data:image/png;base64,AAAA',
  devMode: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPost.mockResolvedValue({ data: { data: CHARGE } });
  mockGet.mockResolvedValue({ data: { data: { status: 'AWAITING_PAYMENT' } } });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PixModal', () => {
  it('offers a close-only "Continuar depois" action with a resume note (no "Cancelar compra")', async () => {
    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={jest.fn()} />);

    await waitFor(() => expect(screen.getByText('Continuar depois')).toBeInTheDocument());
    expect(screen.queryByText('Cancelar compra')).not.toBeInTheDocument();
    expect(screen.getByText(/Meus Pedidos/i)).toBeInTheDocument();
  });

  it('stops polling once the order leaves AWAITING_PAYMENT, and confirms', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet
      .mockResolvedValueOnce({ data: { data: { status: 'AWAITING_PAYMENT' } } })
      .mockResolvedValueOnce({ data: { data: { status: 'PAYMENT_APPROVED' } } });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    // let the charge-create promise settle
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4000); }); // tick 1 -> AWAITING
    await act(async () => { jest.advanceTimersByTime(4000); }); // tick 2 -> APPROVED

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('order-1'));

    const callsAfterConfirm = mockGet.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(mockGet.mock.calls.length).toBe(callsAfterConfirm); // interval cleared
  });

  it('"Simular pagamento" only asks for the simulation; the order confirms through the regular poll, as in production', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockPost.mockImplementation(async (url: string) =>
      url.endsWith('/pix/simulate')
        ? { data: { data: { status: 'AWAITING_PAYMENT' } } }
        : { data: { data: { ...CHARGE, devMode: true } } },
    );

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { fireEvent.click(screen.getByText(/Simular pagamento/)); });

    expect(mockPost).toHaveBeenCalledWith('/api/orders/order-1/pix/simulate');
    expect(toastInfo).toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled(); // no shortcut: the webhook confirms

    mockGet.mockResolvedValue({ data: { data: { status: 'PAYMENT_APPROVED' } } });
    await act(async () => { jest.advanceTimersByTime(4000); });
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith('order-1'));
  });

  it('renders a mm:ss countdown from charge.expiresAt, ticking down', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:01:05.000Z' } }, // 65s out
    });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    await waitFor(() => expect(screen.getByText(/01:05/)).toBeInTheDocument());
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(screen.getByText(/00:05/)).toBeInTheDocument();
  });

  it('renders a progress bar that shrinks toward zero as the deadline approaches', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:00:10.000Z' } }, // 10s out
    });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const bar = screen.getByRole('progressbar');
    expect(Number(bar.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(95);

    await act(async () => { jest.advanceTimersByTime(5000); });
    const halfway = Number(bar.getAttribute('aria-valuenow'));
    expect(halfway).toBeGreaterThanOrEqual(45);
    expect(halfway).toBeLessThanOrEqual(55);
  });

  it('at zero, with no observed payment, reads the order once and shows the expired state (no redirect)', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    const onConfirmed = jest.fn();
    mockPost.mockResolvedValue({
      data: { data: { ...CHARGE, expiresAt: '2030-01-01T00:00:03.000Z' } }, // 3s out
    });
    mockGet.mockResolvedValue({ data: { data: { status: 'CANCELLED' } } });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    // 3s < the 4s poll interval, so this is the only GET in flight — the
    // countdown-triggered authoritative read, not the regular poll.
    await act(async () => { jest.advanceTimersByTime(3_000); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('/api/orders/order-1');
    await waitFor(() => expect(screen.getByText('O pagamento expirou')).toBeInTheDocument());
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('a poll tick observing CANCELLED stops the poll and shows the expired state', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    mockGet.mockResolvedValueOnce({ data: { data: { status: 'CANCELLED' } } });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={onConfirmed} />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => { jest.advanceTimersByTime(4_000); }); // one poll tick
    await waitFor(() => expect(screen.getByText('O pagamento expirou')).toBeInTheDocument());
    expect(onConfirmed).not.toHaveBeenCalled();

    const callsAfterExpired = mockGet.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(20_000); });
    expect(mockGet.mock.calls.length).toBe(callsAfterExpired); // poll cleared
  });

  it('surfaces a copy failure instead of throwing', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
    });

    render(<PixModal orderId="order-1" onClose={jest.fn()} onConfirmed={jest.fn()} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /copiar/i })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /copiar/i }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/não foi possível copiar/i)),
    );
  });
});
