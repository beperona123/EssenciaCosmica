import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { HeaderDropdownWindow } from './HeaderDropdownWindow';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';
import { DeferredCartDrawer } from '@/features/checkout/components/DeferredCartDrawer';

// perf-home-startup-js: the cart drawer's code loads after the page load; load it once up front so
// every test sees the open cart as soon as it renders.
beforeAll(() => DeferredCartDrawer.preload());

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
  const Div = ({
    initial: _i, animate: _a, exit: _e, transition: _t, drag: _d, dragListener: _dl, dragControls: _dctl, dragConstraints: _dc, dragElastic: _de, onDragEnd: _ode, ...props
  }: React.ComponentPropsWithoutRef<'div'> & Record<string, unknown>) => <div {...props} />;
  const motionProxy = new Proxy({}, { get: () => Div });
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: motionProxy,
    m: motionProxy,
    useReducedMotion: () => false,
    useDragControls: () => ({ start: jest.fn() }),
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
  it('shows the reservation countdown and reassuring subtext when the cart has live holds', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 240, hasHolds: true, status: 'reserved' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Seus itens estão reservados por 04:00');
    expect(
      screen.getByText(
        'Se o tempo terminar, você não perde o carrinho: basta clicar em reservar novamente para checar a disponibilidade no estoque.',
      ),
    ).toBeInTheDocument();
  });

  it('shows calm reassurance message, unreserved styling with pill, and reserve button when items have no live hold', () => {
    const reserve = jest.fn();
    const reserveAgain = jest.fn();
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0, hasHolds: false, status: 'unreserved', reserve, reserveAgain,
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'A reserva temporária dos seus itens expirou. Se os produtos ainda estiverem disponíveis no estoque, reservamos novamente para você sem problema.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reservar novamente/i })).toBeInTheDocument();
    expect(screen.getByText('Prioridade liberada')).toBeInTheDocument();
    expect(reserve).not.toHaveBeenCalled();
    expect(reserveAgain).not.toHaveBeenCalled();
  });

  it('calls reserveAgain when clicking the reserve button', async () => {
    const reserveAgain = jest.fn().mockResolvedValue({ kind: 'full' });
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0, hasHolds: false, status: 'unreserved', reserveAgain,
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    const btn = screen.getByRole('button', { name: /reservar novamente/i });
    await act(async () => {
      btn.click();
    });
    expect(reserveAgain).toHaveBeenCalled();
  });

  it('displays inline notice detailing partial adjustments when reserveAgain grants partially', () => {
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0,
      hasHolds: false,
      status: 'unreserved',
      lastOutcome: {
        kind: 'partial',
        changes: [{ productId: 'p1', name: 'Vela', wanted: 3, granted: 1 }],
      },
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByText(/Vela: você queria 3, restam 1/i)).toBeInTheDocument();
  });

  it('displays sold-out message and link to products when cart is sold out', () => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [],
      updateQuantity: jest.fn(),
      removeItem: jest.fn(),
    });
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: null,
      hasHolds: false,
      status: 'idle',
      lastOutcome: { kind: 'soldOut' },
    });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.getByText('Que pena, os produtos do seu carrinho esgotaram no estoque')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /confira nossos produtos|ver produtos|explorar produtos/i })).toBeInTheDocument();
  });

  it('renders no countdown while the holds are still loading', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
    expect(screen.queryByText('O tempo da sua reserva acabou')).not.toBeInTheDocument();
  });

  it('closes the open cart on Escape', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 240, hasHolds: true, status: 'reserved' });
    const onClose = jest.fn();
    render(<HeaderDropdownWindow activeMenu="cart" onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mounts no cart panel for the account-menu instance (withCart={false})', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 240, hasHolds: true, status: 'reserved' });
    render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} withCart={false} />);
    expect(screen.queryByRole('dialog', { name: 'Meu carrinho' })).not.toBeInTheDocument();
  });

  it('shows no countdown next to the cart icon while the dropdown is closed', () => {
    render(<HeaderDropdownWindow activeMenu="none" onClose={jest.fn()} />);
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
  });

  it.each(['https://picsum.photos/seed/x/900/900', '/media/abc123.jpg'])(
    'serves the cart thumbnail %s directly, without the /_next/image optimizer and without throwing',
    (image) => {
      (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
      (useCartStore as unknown as jest.Mock).mockReturnValue({
        items: [{ productId: 'p1', name: 'Vela', category: 'c', image, price: 10, quantity: 1 }],
        updateQuantity: jest.fn(),
        removeItem: jest.fn(),
      });
      render(<HeaderDropdownWindow activeMenu="cart" onClose={jest.fn()} />);
      const img = screen.getByAltText('Vela');
      expect(img).toHaveAttribute('src', image);
      expect(img).toHaveAttribute('width', '96');
      expect(img).toHaveAttribute('height', '96');
    },
  );
});
