import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { HeaderDropdownWindow } from './HeaderDropdownWindow';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';

jest.mock('@/store/useCartStore');
jest.mock('@/features/checkout/hooks/useCartReservations');
jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: false, logout: jest.fn() }),
}));
jest.mock('@/reusable/ui/RoughCard', () => ({
  RoughCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/reusable/ui/FeedbackModal', () => ({ FeedbackModal: () => null }));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [{ productId: 'p1', name: 'Vela', category: 'c', image: '/i.jpg', price: 10, quantity: 1 }],
    updateQuantity: jest.fn(),
    removeItem: jest.fn(),
  });
});

describe('HeaderDropdownWindow mini-cart countdown', () => {
  it('shows the reservation countdown when the cart has live holds', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 240, hasHolds: true, status: 'reserved' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Seus itens estão reservados por 04:00');
  });

  it('says the reservation ended, without re-reserving, when items have no live hold', () => {
    const reserve = jest.fn();
    const reserveAgain = jest.fn();
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0, hasHolds: false, status: 'unreserved', reserve, reserveAgain,
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
    expect(screen.getByText('O tempo da sua reserva acabou')).toBeInTheDocument();
    expect(reserve).not.toHaveBeenCalled();
    expect(reserveAgain).not.toHaveBeenCalled();
  });

  it('renders no countdown while the holds are still loading', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
    expect(screen.queryByText('O tempo da sua reserva acabou')).not.toBeInTheDocument();
  });

  it('shows no countdown next to the cart icon while the dropdown is closed', () => {
    render(<HeaderDropdownWindow activeMenu="none" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
  });

  it('renders a local-path cart thumbnail through the /_next/image optimizer', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    const img = screen.getByAltText('Vela');
    expect(img.getAttribute('src')).toContain('/_next/image?url=');
    expect(img).toHaveAttribute('width', '96');
    expect(img).toHaveAttribute('height', '96');
  });

  it('renders a thumbnail from an unconfigured remote host without optimizing it and without throwing', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [{ productId: 'p1', name: 'Vela', category: 'c', image: 'https://picsum.photos/seed/x/900/900', price: 10, quantity: 1 }],
      updateQuantity: jest.fn(),
      removeItem: jest.fn(),
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByAltText('Vela')).toHaveAttribute('src', 'https://picsum.photos/seed/x/900/900');
  });
});
