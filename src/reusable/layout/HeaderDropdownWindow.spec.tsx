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
  TransitionLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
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
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 240, hasHolds: true });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Reservado por 04:00');
  });

  it('renders no countdown when there are no holds', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
  });
});
