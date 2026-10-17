import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act, waitFor, renderHook } from '@testing-library/react';
import axios from 'axios';
import { ReservationExpiryHost } from './ReservationExpiryHost';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations, resetCartReservations } from '../hooks/useCartReservations';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

const mockGet = axios.get as jest.Mock;
const mockPut = axios.put as jest.Mock;

function ok(data: unknown) {
  return Promise.resolve({ data });
}

const LINE = (productId: string, quantity = 1) => ({
  productId,
  name: `Produto ${productId}`,
  category: 'c',
  image: 'i',
  price: 50,
  quantity,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockReset();
  mockPut.mockReset();
  resetCartReservations();
  useCartStore.setState({ items: [], pendingOrder: null });
});

describe('ReservationExpiryHost with real hook', () => {
  it('buying into an empty cart does not show the expiry dialog', async () => {
    mockGet.mockReturnValueOnce(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));

    render(<ReservationExpiryHost />);
    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));

    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValueOnce(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b1', granted: 1, requested: 1, expiresAt, shortfall: 0 }),
    );

    await act(async () => {
      await result.current.reserve({ productId: 'p1', quantity: 1 });
    });

    act(() => {
      useCartStore.getState().addItem(LINE('p1', 1));
    });

    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    expect(screen.queryByText('Reservar novamente')).not.toBeInTheDocument();
  });

  it('buying again right after a paid order does not show the expiry dialog', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)], pendingOrder: null });
    mockGet.mockReturnValueOnce(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));

    render(<ReservationExpiryHost />);
    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));

    act(() => {
      useCartStore.getState().clearCart();
    });

    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValueOnce(
      ok({ holds: [{ batchId: 'b2', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b2', granted: 1, requested: 1, expiresAt, shortfall: 0 }),
    );

    await act(async () => {
      await result.current.reserve({ productId: 'p2', quantity: 1 });
    });

    act(() => {
      useCartStore.getState().addItem(LINE('p2', 1));
    });

    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    expect(screen.queryByText('Reservar novamente')).not.toBeInTheDocument();
  });
});
