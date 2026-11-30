import '@testing-library/jest-dom';
import axios from 'axios';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CartPage } from '../CartPage';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '../../hooks/useCartReservations';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const navigate = jest.fn().mockResolvedValue(undefined);
let mockShowOverlay = false;
let mockCurtainCovered = false;
jest.mock('@/reusable/providers/TransitionProvider', () => ({
  useOptionalTransition: () => ({ navigate, showOverlay: mockShowOverlay, isCurtainCovered: mockCurtainCovered, pendingHref: null }),
  useTransitionReady: jest.fn(),
}));
jest.mock('@/store/useCartStore');
const mockRebuy = jest.fn().mockResolvedValue({ kind: 'full' });
jest.mock('../../lib/rebuyOrder', () => ({ rebuyOrder: (...args: unknown[]) => mockRebuy(...args) }));
jest.mock('../../hooks/useCartReservations');
const mockPendingModal = {
  order: null as { id: string; total: number; payBy: string | null } | null,
  isCancelling: false,
  openFromConflict: jest.fn().mockReturnValue(false),
  pay: jest.fn(),
  close: jest.fn(),
  cancelAndMerge: jest.fn(),
};
jest.mock('../../hooks/usePendingOrderModal', () => ({ usePendingOrderModal: () => mockPendingModal }));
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
  OrderSummary: ({ onOrderPlaced, onFinish, onPendingOrderExists }: { onOrderPlaced: (id: string, lines: Array<{ productId: string; quantity: number }>) => void; onFinish: () => void; onPendingOrderExists: (err: unknown) => boolean }) => (
    <>
      <button type="button" onClick={() => onPendingOrderExists({ code: 'refused' })}>refuse</button>
      <button type="button" onClick={() => onOrderPlaced('order-1', [{ productId: 'p1', quantity: 1 }])}>place</button>
      <button type="button" onClick={onFinish}>finish</button>
    </>
  ),
}));
const pixProps: Array<Record<string, unknown>> = [];
// Whether the PixModal component itself is mounted. Unmounting it (rather than
// passing `orderId={null}`) removes its portal at once, with no exit animation.
let pixMounted = false;
jest.mock('../../components/PixModal', () => ({
  PixModal: (props: Record<string, unknown>) => {
    pixProps.push(props);
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      pixMounted = true;
      return () => { pixMounted = false; };
    }, []);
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

const reserveAgain = jest.fn().mockResolvedValue({ kind: 'full' });
const refresh = jest.fn().mockResolvedValue(undefined);
const setPendingOrder = jest.fn();
const clearPendingOrder = jest.fn();
const clearCart = jest.fn();
const resolvePendingOrder = jest.fn();

function reservations(status: string) {
  (useCartReservations as jest.Mock).mockReturnValue({ status, secondsLeft: status === 'reserved' ? 600 : 0, ttlSeconds: 900, reserveAgain, refresh });
}

beforeEach(() => {
  jest.clearAllMocks();
  pixProps.length = 0;
  pixMounted = false;
  mockShowOverlay = false;
  mockCurtainCovered = false;
  mockPendingModal.order = null;
  mockPendingModal.isCancelling = false;
  mockPendingModal.openFromConflict.mockReturnValue(false);
  navigate.mockResolvedValue(undefined);
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [{ productId: 'p1', name: 'Óleo', category: 'c', image: '/i.jpg', price: 100, quantity: 1 }],
    setIsCheckoutFlow: jest.fn(),
    clearCart,
    resolvePendingOrder,
    setPendingOrder,
    clearPendingOrder,
  });
});

describe('CartPage — reservation expiry', () => {
  it('has no expiry dialog of its own: the storefront-wide host resolves it', () => {
    reservations('unreserved');
    render(<CartPage />);
    expect(screen.queryByTestId('reservation-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    expect(reserveAgain).not.toHaveBeenCalled();
  });
});

describe('CartPage — Pix modal wiring', () => {
  it('opens the Pix modal for a new order', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)).toMatchObject({ orderId: 'order-1', mode: 'new' }));
  });

  it('marks the cart as belonging to the new order and re-reads the released holds', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));

    expect(setPendingOrder).toHaveBeenCalledWith('order-1', [{ productId: 'p1', quantity: 1 }]);
    expect(refresh).toHaveBeenCalled();
  });

  // checkout-order-handoff: the order's lines already left the cart, so a new
  // order after an expired charge buys them again ("Comprar novamente").
  it('"Fazer novo pedido" on an expired charge buys the order again into the cart', async () => {
    (axios.get as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 'order-1', status: 'CANCELLED', createdAt: new Date().toISOString(), orderItems: [{ productId: 'p1', productName: 'Óleo', productCategory: 'c', quantity: 1, price: '100' }], promotions: [] } },
    });
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)?.orderId).toBe('order-1'));

    await act(async () => {
      (pixProps.at(-1)!.onNewOrder as () => void)();
    });
    expect(pixProps.at(-1)?.orderId).toBeNull();
    await waitFor(() =>
      expect(mockRebuy).toHaveBeenCalledWith('order-1', [{ productId: 'p1', name: 'Óleo', category: 'c', quantity: 1, unitPrice: 100 }]),
    );
  });

  it('closing to pay later goes through TransitionProvider and keeps pending feedback until settled', async () => {
    let resolveNav!: () => void;
    navigate.mockImplementation(() => new Promise<void>((r) => { resolveNav = r; }));
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)?.orderId).toBe('order-1'));

    act(() => {
      (pixProps.at(-1)!.onClose as () => void)();
    });
    expect(navigate).toHaveBeenCalledWith('/perfil/pedidos/order-1');
    expect(push).not.toHaveBeenCalled();
    expect(pixProps.at(-1)?.isClosing).toBe(true);

    // Double-click while closing does not trigger a second navigation.
    act(() => {
      (pixProps.at(-1)!.onClose as () => void)();
    });
    expect(navigate).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveNav();
    });
    // Unmounted, not just closed: Next keeps this route alive hidden
    // (`cacheComponents`), where an exit animation never finishes and the stale
    // panel would come back when the buyer returns to /carrinho.
    await waitFor(() => expect(pixMounted).toBe(false));
  });

  it('unmounts the Pix modal on a pay-later close only once the rising curtain covers the page', async () => {
    navigate.mockImplementation(() => new Promise<void>(() => {}));
    reservations('reserved');
    const { rerender } = render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixMounted).toBe(true));

    act(() => {
      (pixProps.at(-1)!.onClose as () => void)();
    });
    expect(pixMounted).toBe(true);

    // Rising, not yet covering: the emptied cart would show if the modal left now.
    mockShowOverlay = true;
    rerender(<CartPage />);
    expect(pixMounted).toBe(true);

    mockCurtainCovered = true;
    rerender(<CartPage />);
    expect(pixMounted).toBe(false);
  });

  it('a confirmed payment keeps the Pix modal up while the curtain rises, then unmounts it once covered', async () => {
    navigate.mockImplementation(() => new Promise<void>(() => {}));
    reservations('reserved');
    const { rerender } = render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixMounted).toBe(true));

    act(() => {
      (pixProps.at(-1)!.onConfirmed as (id: string) => void)('order-1');
    });
    mockShowOverlay = true;
    rerender(<CartPage />);
    expect(pixMounted).toBe(true);

    mockCurtainCovered = true;
    rerender(<CartPage />);
    expect(pixMounted).toBe(false);
  });

  it('a new order after a pay-later close mounts the Pix modal again', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixMounted).toBe(true));
    await act(async () => {
      (pixProps.at(-1)!.onClose as () => void)();
    });
    await waitFor(() => expect(pixMounted).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixMounted).toBe(true));
    expect(pixProps.at(-1)?.orderId).toBe('order-1');
  });

  it('a confirmed payment removes the ordered lines and opens the order page through TransitionProvider', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixProps.at(-1)?.orderId).toBe('order-1'));

    act(() => {
      (pixProps.at(-1)!.onConfirmed as (id: string) => void)('order-1');
    });
    expect(resolvePendingOrder).toHaveBeenCalledWith('order-1', 'PAYMENT_APPROVED');
    expect(clearCart).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/perfil/pedidos/order-1');
  });

  it('a confirmed payment unmounts the Pix modal once the order page is reached', async () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'place' }));
    await waitFor(() => expect(pixMounted).toBe(true));

    await act(async () => {
      (pixProps.at(-1)!.onConfirmed as (id: string) => void)('order-1');
    });
    await waitFor(() => expect(pixMounted).toBe(false));
  });

  it('hands a refused submit to the pending-order modal hook', () => {
    mockPendingModal.openFromConflict.mockReturnValue(true);
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByText('refuse'));
    expect(mockPendingModal.openFromConflict).toHaveBeenCalledWith({ code: 'refused' });
  });

  it('shows no pending-order dialog while the buyer has no order awaiting payment', () => {
    reservations('reserved');
    render(<CartPage />);
    expect(screen.queryByRole('dialog', { name: 'Você já tem um pedido aguardando pagamento' })).not.toBeInTheDocument();
  });

  it('wires the dialog\'s three actions to the hook', () => {
    mockPendingModal.order = { id: 'order-9', total: 92, payBy: null };
    reservations('reserved');
    render(<CartPage />);
    expect(screen.getByRole('dialog', { name: 'Você já tem um pedido aguardando pagamento' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pagar pedido pendente' }));
    expect(mockPendingModal.pay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(mockPendingModal.close).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e juntar ao carrinho' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar e juntar' }));
    expect(mockPendingModal.cancelAndMerge).toHaveBeenCalledTimes(1);
  });

  it('shows the Entrega section in the left column for a signed-in buyer', () => {
    reservations('reserved');
    render(<CartPage />);
    expect(screen.getByText('entrega')).toBeInTheDocument();
  });

  it('routes unauthenticated checkout through TransitionProvider', () => {
    reservations('reserved');
    render(<CartPage />);
    fireEvent.click(screen.getByRole('button', { name: 'finish' }));
    expect(navigate).toHaveBeenCalledWith('/cadastro');
    expect(push).not.toHaveBeenCalled();
  });
});
