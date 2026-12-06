import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import axios from 'axios';
import { ReservationExpiryHost } from '../ReservationExpiryHost';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations, type ReserveAgainOutcome } from '../../hooks/useCartReservations';
import { registerPixScreen } from '../../hooks/usePixScreen';

const push = jest.fn();
let mockPathname = '/carrinho';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => mockPathname,
}));
jest.mock('../../hooks/useCartReservations');
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

// `axios` is mocked globally in jest.setup.ts.
const mockGet = axios.get as jest.Mock;

const LINE = { productId: 'p1', name: 'Óleo Lua', category: 'c', image: 'i', price: 10, quantity: 2 };

const reserveAgain = jest.fn<Promise<ReserveAgainOutcome>, []>();
const dismissOutcome = jest.fn();

function reservations(
  status: string,
  lastOutcome: ReserveAgainOutcome | null = null,
  expiryReason: 'expired' | 'returned' = 'expired',
) {
  (useCartReservations as jest.Mock).mockReturnValue({
    status,
    ttlSeconds: 900,
    reserveAgain,
    lastOutcome,
    dismissOutcome,
    refresh,
    expiryReason,
  });
}
const refresh = jest.fn().mockResolvedValue(undefined);

const EXPIRY_TITLE = 'Infelizmente, o tempo do seu carrinho expirou';
const RETURNED_TITLE = 'Você tinha itens no seu carrinho';

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockReset();
  mockPathname = '/carrinho';
  useCartStore.setState({ items: [LINE], pendingOrder: null, isCartDrawerOpen: false });
  reserveAgain.mockResolvedValue({ kind: 'full' });
});

describe('<ReservationExpiryHost />', () => {
  describe('expiry dialog', () => {
    it('shows D3 expired title and text for expiryReason: "expired"', () => {
      reservations('unreserved', null, 'expired');
      render(<ReservationExpiryHost />);

      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
      expect(
        screen.getByText('Seguramos seus itens por 15 minutos e eles voltaram ao estoque. Quer reservá-los de novo?'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reservar novamente' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Esvaziar carrinho' })).toBeInTheDocument();
    });

    it('says "1 minuto" for a one-minute reservation when expired', () => {
      (useCartReservations as jest.Mock).mockReturnValue({
        status: 'unreserved',
        ttlSeconds: 60,
        reserveAgain,
        lastOutcome: null,
        dismissOutcome,
        refresh,
        expiryReason: 'expired',
      });
      render(<ReservationExpiryHost />);

      expect(screen.getByText('Seguramos seus itens por 1 minuto e eles voltaram ao estoque. Quer reservá-los de novo?')).toBeInTheDocument();
    });

    it('shows D3 returned title and text for expiryReason: "returned", keeping both buttons and non-dismissable', () => {
      reservations('unreserved', null, 'returned');
      render(<ReservationExpiryHost />);

      expect(screen.getByText(RETURNED_TITLE)).toBeInTheDocument();
      expect(
        screen.getByText('A reserva deles acabou enquanto você estava fora. Quer reservá-los novamente para comprar?'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reservar novamente' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Esvaziar carrinho' })).toBeInTheDocument();

      // Stays non-dismissable
      expect(screen.queryByLabelText('Fechar')).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(document.querySelector('.fixed.inset-0 > .absolute.inset-0')!);
      expect(screen.getByText(RETURNED_TITLE)).toBeInTheDocument();
    });

    it('cannot be dismissed: no close button, Escape and overlay clicks keep it open', () => {
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      expect(screen.queryByLabelText('Fechar')).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(document.querySelector('.fixed.inset-0 > .absolute.inset-0')!);

      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
    });

    it.each(['reserved', 'ending', 'loading', 'unavailable', 'idle'])('stays closed while %s', (status) => {
      reservations(status);
      render(<ReservationExpiryHost />);

      expect(screen.queryByText(EXPIRY_TITLE)).not.toBeInTheDocument();
    });

    // checkout-order-handoff: the pending order's lines already left the cart;
    // what is in it now is a new cart whose expired holds deserve the dialog.
    it('opens for a new cart even while an earlier order awaits payment', () => {
      mockGet.mockReturnValue(new Promise(() => {}));
      useCartStore.setState({ pendingOrder: { id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: null, lines: [{ productId: 'p9', quantity: 2 }] } });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
    });

    it('stays closed while a Pix payment screen is open', () => {
      reservations('unreserved');
      let release!: () => void;
      act(() => {
        release = registerPixScreen();
      });
      render(<ReservationExpiryHost />);
      expect(screen.queryByText(EXPIRY_TITLE)).not.toBeInTheDocument();

      act(() => release());
      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
    });

    it('"Esvaziar carrinho" empties the cart without a reservation request', () => {
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      fireEvent.click(screen.getByRole('button', { name: 'Esvaziar carrinho' }));

      expect(useCartStore.getState().items).toEqual([]);
      expect(reserveAgain).not.toHaveBeenCalled();
    });

    it('"Reservar novamente" calls reserveAgain and disables both buttons while in flight', async () => {
      let resolve!: (o: ReserveAgainOutcome) => void;
      reserveAgain.mockReturnValue(new Promise((r) => { resolve = r; }));
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      fireEvent.click(screen.getByRole('button', { name: 'Reservar novamente' }));

      expect(reserveAgain).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Esvaziar carrinho' })).toBeDisabled());
      await act(async () => resolve({ kind: 'full' }));
    });

    it('failed: keeps the expiry dialog open with the inline retry message', async () => {
      reserveAgain.mockResolvedValue({ kind: 'failed' });
      reservations('unreserved');
      const { rerender } = render(<ReservationExpiryHost />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Reservar novamente' }));
      });
      // A failed PUT marks the store unavailable; the dialog must not close because of it.
      reservations('unavailable');
      rerender(<ReservationExpiryHost />);

      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
      expect(screen.getByText('Não foi possível reservar agora. Tente novamente.')).toBeInTheDocument();
    });
  });

  describe('a failure only keeps its own dialog open', () => {
    it('once the cart is reserved again, a later store outage does not reopen the expiry dialog', async () => {
      reserveAgain.mockResolvedValue({ kind: 'failed' });
      reservations('unreserved');
      const { rerender } = render(<ReservationExpiryHost />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Reservar novamente' }));
      });

      reservations('reserved');
      rerender(<ReservationExpiryHost />);
      reservations('unavailable');
      rerender(<ReservationExpiryHost />);

      expect(screen.queryByText(EXPIRY_TITLE)).not.toBeInTheDocument();
    });
  });

  describe('outcome dialogs', () => {
    it('partial: lists each change and says the rest is reserved', () => {
      reservations('reserved', {
        kind: 'partial',
        changes: [
          { productId: 'p1', name: 'Óleo Lua', wanted: 3, granted: 1 },
          { productId: 'p2', name: 'Óleo Sol', wanted: 1, granted: 0 },
        ],
      });
      render(<ReservationExpiryHost />);

      expect(screen.getByText('Alguns itens não estão mais disponíveis')).toBeInTheDocument();
      expect(screen.getByText('Óleo Lua: você queria 3, restam 1')).toBeInTheDocument();
      expect(screen.getByText('Óleo Sol: esgotado, removido do carrinho')).toBeInTheDocument();
      expect(screen.getByText('Reservamos o que ainda estava disponível.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
      expect(dismissOutcome).toHaveBeenCalled();
    });

    it('soldOut: "Voltar para a loja" leads home', () => {
      useCartStore.setState({ items: [] });
      reservations('idle', { kind: 'soldOut' });
      render(<ReservationExpiryHost />);

      expect(screen.getByText('Que pena! Os produtos esgotaram')).toBeInTheDocument();
      expect(
        screen.getByText('Todos os itens do seu carrinho foram reservados ou comprados por outras pessoas.'),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Voltar para a loja' }));
      expect(dismissOutcome).toHaveBeenCalled();
      expect(push).toHaveBeenCalledWith('/');
    });
  });

  describe('pending-order check', () => {
    const pending = () => ({ id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: null, lines: [{ productId: 'p1', quantity: 2 }] });

    // checkout-order-handoff: the order's lines left the cart when it was
    // placed; a read only clears the notice and never touches the cart.
    it('reads the order on load and clears the notice once it is paid, leaving the cart alone', async () => {
      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'PAYMENT_APPROVED' } } });
      useCartStore.setState({ pendingOrder: pending() });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
      expect(useCartStore.getState().items).toHaveLength(1);
      expect(mockGet).toHaveBeenCalledWith('/api/orders/ord-1');
    });

    it('a cancelled order clears the marker and the expiry dialog opens', async () => {
      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'CANCELLED' } } });
      useCartStore.setState({ pendingOrder: pending() });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      await waitFor(() => expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument());
      expect(useCartStore.getState().items).toHaveLength(1);
    });

    it('re-reads on focus', async () => {
      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'AWAITING_PAYMENT' } } });
      useCartStore.setState({ pendingOrder: pending() });
      reservations('unreserved');
      render(<ReservationExpiryHost />);
      await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));

      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'PAYMENT_APPROVED' } } });
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });

      await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
    });

    it('a failed read keeps the marker until its deadline plus grace', async () => {
      mockGet.mockRejectedValue({ response: { status: 401 } });
      useCartStore.setState({
        pendingOrder: { id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(), lines: [] },
      });
      reservations('unreserved');
      render(<ReservationExpiryHost />);
      await waitFor(() => expect(mockGet).toHaveBeenCalled());

      expect(useCartStore.getState().pendingOrder?.id).toBe('ord-1');
      // The cart's own expired holds still get the dialog (a new purchase).
      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
    });

    it('a page left open re-reads after the grace period and lets an unreadable order go', async () => {
      jest.useFakeTimers();
      try {
        mockGet.mockRejectedValue({ response: { status: 401 } });
        useCartStore.setState({
          pendingOrder: { id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 1_000).toISOString(), lines: [] },
        });
        reservations('unreserved');
        render(<ReservationExpiryHost />);

        // The first read at the deadline still falls inside the grace period.
        await act(async () => { await jest.advanceTimersByTimeAsync(5_000); });
        expect(useCartStore.getState().pendingOrder?.id).toBe('ord-1');

        await act(async () => { await jest.advanceTimersByTimeAsync(3 * 60_000); });
        expect(useCartStore.getState().pendingOrder).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('an order still awaiting payment with no Pix charge after the fallback window lets the cart go', async () => {
      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'AWAITING_PAYMENT' } } });
      useCartStore.setState({
        pendingOrder: { id: 'ord-1', placedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), expiresAt: null, lines: [] },
      });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
      expect(useCartStore.getState().items).toHaveLength(1);
    });

    it("trusts the server's Pix deadline: a charge issued elsewhere keeps the order pending past the fallback window", async () => {
      const serverDeadline = new Date(Date.now() + 10 * 60_000).toISOString();
      mockGet.mockResolvedValue({ data: { data: { id: 'ord-1', status: 'AWAITING_PAYMENT', paymentExpiresAt: serverDeadline } } });
      useCartStore.setState({
        pendingOrder: { id: 'ord-1', placedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), expiresAt: null, lines: [] },
      });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      await waitFor(() => expect(useCartStore.getState().pendingOrder?.expiresAt).toBe(serverDeadline));
      expect(useCartStore.getState().pendingOrder?.id).toBe('ord-1');
    });

    it('a failed read past the deadline plus grace clears the marker', async () => {
      mockGet.mockRejectedValue({ response: { status: 401 } });
      useCartStore.setState({
        pendingOrder: { id: 'ord-1', placedAt: new Date(Date.now() - 3 * 3600_000).toISOString(), expiresAt: new Date(Date.now() - 3600_000).toISOString(), lines: [] },
      });
      reservations('unreserved');
      render(<ReservationExpiryHost />);

      await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
      expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
    });

    it('recovers from a transient error right after the deadline without stalling for the full grace period', async () => {
      jest.useFakeTimers();
      try {
        mockGet
          .mockResolvedValueOnce({ data: { data: { id: 'ord-1', status: 'AWAITING_PAYMENT' } } })
          .mockRejectedValueOnce({ response: { status: 503 } })
          .mockResolvedValueOnce({ data: { data: { id: 'ord-1', status: 'CANCELLED' } } });
        useCartStore.setState({
          pendingOrder: { id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 1_000).toISOString(), lines: [{ productId: 'p1', quantity: 2 }] },
        });
        reservations('unreserved');
        render(<ReservationExpiryHost />);

        await act(async () => { await jest.advanceTimersByTimeAsync(5_000); });
        expect(useCartStore.getState().pendingOrder?.id).toBe('ord-1');

        await act(async () => { await jest.advanceTimersByTimeAsync(15_000); });
        expect(useCartStore.getState().pendingOrder).toBeNull();
        expect(screen.getByText(EXPIRY_TITLE)).toBeInTheDocument();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('outside checkout (/carrinho) — calm UX', () => {
    beforeEach(() => {
      mockPathname = '/';
      useCartStore.setState({ isCartDrawerOpen: false });
    });

    it('active expiry (expiryReason: "expired") calls openCartDrawer and renders no FeedbackModal', () => {
      reservations('unreserved', null, 'expired');
      render(<ReservationExpiryHost />);

      expect(useCartStore.getState().isCartDrawerOpen).toBe(true);
      expect(screen.queryByText(EXPIRY_TITLE)).not.toBeInTheDocument();
      expect(screen.queryByText(RETURNED_TITLE)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reservar novamente' })).not.toBeInTheDocument();
    });

    it('delayed return (expiryReason: "returned") does not call openCartDrawer and renders no FeedbackModal', () => {
      reservations('unreserved', null, 'returned');
      render(<ReservationExpiryHost />);

      expect(useCartStore.getState().isCartDrawerOpen).toBe(false);
      expect(screen.queryByText(EXPIRY_TITLE)).not.toBeInTheDocument();
      expect(screen.queryByText(RETURNED_TITLE)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reservar novamente' })).not.toBeInTheDocument();
    });
  });
});
