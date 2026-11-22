import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act, fireEvent, within, waitFor } from '@testing-library/react';
import { CartDrawer } from './CartDrawer';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '@/features/checkout/hooks/useCartReservations';

jest.mock('@/store/useCartStore');
jest.mock('@/features/checkout/hooks/useCartReservations');
const mockToastLimit = jest.fn();
jest.mock('@/lib/toast', () => ({ appToast: { productLimit: () => mockToastLimit() } }));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children, href, onClick }: { children: React.ReactNode; href: string; onClick?: () => void }) => (
    <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  const Div = ({
    initial: _i, animate: _a, exit: _e, transition: _t, drag: _d, dragListener: _dl, dragControls: _dctl, dragConstraints: _dc, dragElastic: _de, onDragEnd: _ode, ...props
  }: React.ComponentPropsWithoutRef<'div'> & Record<string, unknown>) => <div {...props} />;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => Div }),
    useReducedMotion: () => false,
    useDragControls: () => ({ start: jest.fn() }),
  };
});

const ITEMS = [
  { productId: 'p1', slug: 'desejo', name: 'Desejo', category: 'Blend de Óleos Essenciais', image: '/media/a.jpg', price: 102, quantity: 1 },
  { productId: 'p2', name: 'Calma', category: 'Blend de Óleos Essenciais', image: '/media/b.jpg', price: 90, quantity: 2 },
];

function mockCart(items = ITEMS) {
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items,
    updateQuantity: jest.fn(),
    removeItem: jest.fn(),
  });
}

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

beforeEach(() => {
  jest.clearAllMocks();
  setWidth(1280);
  mockCart();
  (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 1785, hasHolds: true, status: 'reserved' });
});

describe('CartDrawer layout', () => {
  it('is a right drawer from the lg breakpoint up and a bottom sheet below it', () => {
    const { unmount } = render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Meu carrinho' })).toHaveAttribute('data-placement', 'right');
    unmount();

    setWidth(390);
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Meu carrinho' })).toHaveAttribute('data-placement', 'bottom');
  });

  it('shows the title, the item count, and a 44px close button that closes the panel', () => {
    const onClose = jest.fn();
    render(<CartDrawer isOpen onClose={onClose} />);
    expect(screen.getByText('Meu Carrinho')).toBeInTheDocument();
    expect(screen.getByText('3 itens')).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Fechar carrinho' });
    expect(close).toHaveClass('h-11', 'w-11', 'rounded-full');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('contains no emoji and no ✕ glyph (vector icons only)', () => {
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    const text = screen.getByRole('dialog').textContent ?? '';
    expect(text).not.toMatch(/\p{Extended_Pictographic}|✕|✖|✗/u);
  });

  it('lists every item with its category, quantity stepper, price and a remove action', () => {
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    const list = screen.getByTestId('cart-drawer-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Desejo')).toBeInTheDocument();
    expect(within(list).getByText('Calma')).toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: 'Remover' })).toHaveLength(2);
    expect(within(list).getAllByRole('button', { name: '+' })).toHaveLength(2);
    expect(within(list).getAllByRole('button', { name: '-' })).toHaveLength(2);
  });

  it('keeps the subtotal and the checkout action in a footer outside the scrolling list', () => {
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    const footer = screen.getByTestId('cart-drawer-footer');
    expect(footer).toHaveTextContent('R$ 282,00');
    expect(within(footer).getByRole('button', { name: 'Finalizar Compra' })).toBeInTheDocument();
    expect(screen.getByTestId('cart-drawer-list')).not.toContainElement(footer);
  });
});

describe('CartDrawer reservation banners', () => {
  it('shows the emerald held banner with the live countdown and the reassurance copy', () => {
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    const banner = screen.getByTestId('cart-drawer-banner');
    expect(banner).toHaveAttribute('data-state', 'reserved');
    expect(screen.getByTestId('reservation-countdown')).toHaveTextContent('Seus itens estão reservados por 29:45');
    expect(
      screen.getByText(
        'Se o tempo terminar, você não perde o carrinho: basta clicar em reservar novamente para checar a disponibilidade no estoque.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the amber expired banner, keeps the items, and re-reserves only on click', async () => {
    const reserveAgain = jest.fn().mockResolvedValue({ kind: 'full' });
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0, hasHolds: false, status: 'unreserved', reserveAgain,
    });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByTestId('cart-drawer-banner')).toHaveAttribute('data-state', 'unreserved');
    expect(screen.queryByTestId('reservation-countdown')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'A reserva temporária dos seus itens expirou. Se os produtos ainda estiverem disponíveis no estoque, reservamos novamente para você sem problema.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Prioridade liberada')).toHaveLength(2);
    expect(reserveAgain).not.toHaveBeenCalled();

    const button = screen.getByRole('button', { name: 'Reservar novamente meu carrinho' });
    await act(async () => {
      button.click();
    });
    expect(reserveAgain).toHaveBeenCalledTimes(1);
  });

  it('disables the re-reserve button and says so while the request is in flight', async () => {
    let resolve: (v: unknown) => void = () => {};
    const reserveAgain = jest.fn().mockReturnValue(new Promise((r) => { resolve = r; }));
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0, hasHolds: false, status: 'unreserved', reserveAgain,
    });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    await act(async () => {
      screen.getByRole('button', { name: 'Reservar novamente meu carrinho' }).click();
    });
    expect(screen.getByRole('button', { name: /reservando/i })).toBeDisabled();
    await act(async () => resolve({ kind: 'full' }));
    expect(screen.getByRole('button', { name: 'Reservar novamente meu carrinho' })).toBeEnabled();
  });

  it('renders no banner while the holds are loading', () => {
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'loading' });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.queryByTestId('cart-drawer-banner')).not.toBeInTheDocument();
  });

  it('lists the partial adjustments after a partial re-reservation', () => {
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: 0,
      hasHolds: false,
      status: 'unreserved',
      lastOutcome: { kind: 'partial', changes: [{ productId: 'p1', name: 'Desejo', wanted: 3, granted: 1 }] },
    });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByText('Alguns itens foram ajustados de acordo com o estoque disponível:')).toBeInTheDocument();
    expect(screen.getByText('Desejo: você queria 3, restam 1')).toBeInTheDocument();
  });
});

describe('CartDrawer empty states', () => {
  it('shows the empty message and a link to the products', () => {
    mockCart([]);
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: null, hasHolds: false, status: 'idle' });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByText('Seu carrinho está vazio')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confira nossos Produtos' })).toBeInTheDocument();
    expect(screen.queryByTestId('cart-drawer-footer')).not.toBeInTheDocument();
  });

  it('shows the sold-out message when the held products ran out', () => {
    mockCart([]);
    (useCartReservations as jest.Mock).mockReturnValue({
      secondsLeft: null, hasHolds: false, status: 'idle', lastOutcome: { kind: 'soldOut' },
    });
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByText('Que pena, os produtos do seu carrinho esgotaram no estoque')).toBeInTheDocument();
  });

  // product-media-required-to-sell C4: a line without an image shows the brand
  // placeholder, never an <img> with an empty src.
  it('shows the brand placeholder for a line without an image', () => {
    mockCart([{ ...ITEMS[0], image: '' }]);
    const { container } = render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.getByTestId('product-image-placeholder')).toHaveAccessibleName('Desejo');
    expect(container.querySelector('img[src=""], img:not([src])')).toBeNull();
  });

  // storefront-links-and-cards U-18: a line's image and name open the product,
  // and the drawer closes on that navigation.
  it('links each line\'s image and name to its product and closes on click', () => {
    const onClose = jest.fn();
    render(<CartDrawer isOpen onClose={onClose} />);
    const links = screen.getAllByRole('link', { name: 'Desejo' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/produtos/desejo');
    // A line saved before slugs existed carries no slug and still links by id.
    for (const link of screen.getAllByRole('link', { name: 'Calma' })) expect(link).toHaveAttribute('href', '/produtos/p2');
    fireEvent.click(links[0]);
    expect(onClose).toHaveBeenCalled();
  });
});


describe('CartDrawer per-product limit (cart-product-limit-feedback)', () => {
  const reserve = jest.fn();
  const oneLine = (quantity: number) => [
    { productId: 'p1', slug: 'desejo', name: 'Desejo', category: 'Blend de Óleos Essenciais', image: '/media/a.jpg', price: 100, quantity },
  ];

  beforeEach(() => {
    reserve.mockReset();
    (useCartReservations as jest.Mock).mockReturnValue({ secondsLeft: 1785, hasHolds: true, status: 'reserved', reserve });
  });

  it('"+" reserves the next unit before the line grows (it never skipped the server)', async () => {
    mockCart(oneLine(2));
    reserve.mockResolvedValue({ batchId: 'b1', granted: 3, requested: 3, expiresAt: 'x', shortfall: 0 });
    render(<CartDrawer isOpen onClose={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '+' }));

    await waitFor(() => expect(reserve).toHaveBeenCalledWith({ productId: 'p1', quantity: 3 }));
    expect(await screen.findByText('3')).toBeInTheDocument();
  });

  it('keeps the line where the server stopped it and says why when stock ran short', async () => {
    mockCart(oneLine(2));
    reserve.mockResolvedValue({ batchId: 'b1', granted: 2, requested: 3, expiresAt: 'x', shortfall: 1 });
    render(<CartDrawer isOpen onClose={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '+' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Apenas 2 unidades disponíveis');
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('at the limit shows the notice, marks "+" unavailable with the reason, and a tap shows the toast without a request', () => {
    mockCart(oneLine(5));
    render(<CartDrawer isOpen onClose={jest.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent('Você chegou no limite de 5 unidades deste produto');
    const plus = screen.getByRole('button', { name: 'Limite de 5 unidades por produto atingido' });
    expect(plus).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(plus);

    expect(mockToastLimit).toHaveBeenCalledTimes(1);
    expect(reserve).not.toHaveBeenCalled();
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('locks "-" while a "+" reservation is in flight, so its answer cannot overwrite the decrease', async () => {
    mockCart(oneLine(2));
    let resolve: (v: unknown) => void = () => undefined;
    reserve.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<CartDrawer isOpen onClose={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '+' }));
    await waitFor(() => expect(reserve).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '-' })).toBeDisabled();

    await act(async () => {
      resolve({ batchId: 'b1', granted: 3, requested: 3, expiresAt: 'x', shortfall: 0 });
    });
    expect(screen.getByRole('button', { name: '-' })).not.toBeDisabled();
  });

  it('shows no notice below the limit', () => {
    mockCart(oneLine(4));
    render(<CartDrawer isOpen onClose={jest.fn()} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
