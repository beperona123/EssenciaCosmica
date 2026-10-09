import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CartPage } from '../CartPage';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '../../hooks/useCartReservations';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@/store/useCartStore');
jest.mock('../../hooks/useCartReservations');
jest.mock('../../hooks/useOrderQuote', () => ({ useOrderQuote: () => ({ quote: null }) }));
jest.mock('@/features/auth/providers/AuthProvider', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
jest.mock('../../components/CartItemList', () => ({ CartItemList: () => <div>itens</div> }));
jest.mock('../../components/AddressSelector', () => ({ AddressSelector: () => <div>endereços</div> }));
jest.mock('../../components/ShippingOptions', () => ({ ShippingOptions: () => <div>entrega</div> }));
jest.mock('../../components/ShippingCalculator', () => ({ ShippingCalculator: () => null }));
jest.mock('../../components/OrderSummary', () => ({
  OrderSummary: ({ onOrderPlaced }: { onOrderPlaced: (id: string) => void }) => (
    <button type="button" onClick={() => onOrderPlaced('order-1')}>place</button>
  ),
}));
const pixProps: Array<Record<string, unknown>> = [];
jest.mock('../../components/PixModal', () => ({
  PixModal: (props: Record<string, unknown>) => {
    pixProps.push(props);
    return props.orderId ? <div data-testid="pix-modal" /> : null;
  },
}));
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

const reserveAgain = jest.fn().mockResolvedValue(undefined);

function reservations(status: string) {
  (useCartReservations as jest.Mock).mockReturnValue({ status, secondsLeft: status === 'reserved' ? 600 : 0, ttlSeconds: 900, reserveAgain });
}

beforeEach(() => {
  jest.clearAllMocks();
  pixProps.length = 0;
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [{ productId: 'p1', name: 'Óleo', category: 'c', image: '/i.jpg', price: 100, quantity: 1 }],
    setIsCheckoutFlow: jest.fn(),
    clearCart: jest.fn(),
  });
});

describe('CartPage — reservation expiry dialog', () => {
  it('does not show the old reservation bar at the top', () => {
    reservations('reserved');
    render(<CartPage />);
    expect(screen.queryByTestId('reservation-bar')).not.toBeInTheDocument();
    expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument();
  });

  it('asks "Reservar novamente?" with the one-sentence reason when the hold runs out', async () => {
    reservations('ending');
    const { rerender } = render(<CartPage />);

    reservations('unreserved');
    rerender(<CartPage />);

    expect(await screen.findByText('Reservar novamente?')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Como trabalhamos com lotes de quantidade limitada, seus itens ficam reservados por 15 minutos e voltam ao estoque quando o tempo acaba.',
      ),
    ).toBeInTheDocument();
    expect(reserveAgain).not.toHaveBeenCalled();
  });

  it('asks the same question when the cart arrives with no live holds', async () => {
    reservations('unreserved');
    render(<CartPage />);
    expect(await screen.findByText('Reservar novamente?')).toBeInTheDocument();
  });

  it('confirming reserves the cart again and closes the dialog', async () => {
    reservations('unreserved');
    reserveAgain.mockImplementationOnce(async () => reservations('reserved'));
    const { rerender } = render(<CartPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reservar novamente' }));
    await waitFor(() => expect(reserveAgain).toHaveBeenCalledTimes(1));
    rerender(<CartPage />);

    await waitFor(() => expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument());
  });

  it('after a confirm, the next lapse asks again even if it jumps straight to unreserved', async () => {
    reservations('unreserved');
    const view = render(<CartPage />);
    // As in the app: the store update re-renders the page as "reserved"
    // before the awaited confirm handler resumes.
    reserveAgain.mockImplementationOnce(async () => {
      reservations('reserved');
      act(() => view.rerender(<CartPage />));
    });
    const { rerender } = view;

    fireEvent.click(await screen.findByRole('button', { name: 'Reservar novamente' }));
    await waitFor(() => expect(reserveAgain).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument());

    // e.g. the laptop slept through the whole "ending" window.
    reservations('unreserved');
    rerender(<CartPage />);
    expect(await screen.findByText('Reservar novamente?')).toBeInTheDocument();
  });

  it('"Agora não" closes the dialog without reserving and does not reopen it while still unreserved', async () => {
    reservations('unreserved');
    const { rerender } = render(<CartPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Agora não' }));
    await waitFor(() => expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument());

    rerender(<CartPage />);
    expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument();
    expect(reserveAgain).not.toHaveBeenCalled();
  });

  it('never asks while a Pix payment is open (placing the order releases the holds)', async () => {
    reservations('reserved');
    const { rerender } = render(<CartPage />);

    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    expect(await screen.findByTestId('pix-modal')).toBeInTheDocument();

    reservations('unreserved');
    rerender(<CartPage />);
    expect(screen.queryByText('Reservar novamente?')).not.toBeInTheDocument();
  });
});

describe('CartPage — Pix modal wiring', () => {
  it('opens the Pix modal for a new order', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)).toMatchObject({ orderId: 'order-1', mode: 'new' }));
  });

  it('closing to pay later goes to the order page, where payment can be reopened', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)?.orderId).toBe('order-1'));

    act(() => {
      (pixProps.at(-1)!.onClose as () => void)();
    });
    expect(push).toHaveBeenCalledWith('/perfil/pedidos/order-1');
  });

  it('a confirmed payment empties the cart and opens the order page', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)?.orderId).toBe('order-1'));

    act(() => {
      (pixProps.at(-1)!.onConfirmed as (id: string) => void)('order-1');
    });
    expect(push).toHaveBeenCalledWith('/perfil/pedidos/order-1');
  });

  it('shows the Entrega section in the left column for a signed-in buyer', () => {
    reservations('reserved');
    render(<CartPage />);
    expect(screen.getByText('entrega')).toBeInTheDocument();
  });
});
