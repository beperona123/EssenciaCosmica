import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { PixModal } from '../PixModal';

const toastError = jest.fn();
jest.mock('@/lib/toast', () => ({
  appToast: { error: (m: string) => toastError(m), success: jest.fn(), warning: jest.fn() },
}));

const mockPost = axios.post as jest.Mock;
const mockGet = axios.get as jest.Mock;

const CHARGE = {
  id: 'ch_1',
  status: 'PENDING',
  brCode: '00020126BR-CODE',
  brCodeBase64: 'data:image/png;base64,AAAA',
  devMode: false,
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
