import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CartItemList } from '../CartItemList';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '../../hooks/useCartReservations';

jest.mock('@/store/useCartStore');
jest.mock('../../hooks/useCartReservations');
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ children, href, ...rest }: { children: React.ReactNode; href: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

const mockReserve = jest.fn();
const mockUpdateQuantity = jest.fn();
const mockRemoveItem = jest.fn();

function setCart(quantity: number, slug: string | null = 'produto-1') {
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [
      {
        productId: '1',
        slug: slug ?? undefined,
        name: 'Product 1',
        category: 'Cat 1',
        image: '/img.jpg',
        price: 100,
        quantity,
      },
    ],
    updateQuantity: mockUpdateQuantity,
    removeItem: mockRemoveItem,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReserve.mockResolvedValue({ batchId: 'b1', granted: 99, requested: 1, expiresAt: 'x', shortfall: 0 });
  (useCartReservations as jest.Mock).mockReturnValue({ reserve: mockReserve });
  setCart(2);
});

describe('CartItemList', () => {
  it('renders the line', () => {
    render(<CartItemList />);
    expect(screen.getByText('Product 1')).toBeInTheDocument();
    expect(screen.getByText(/200,00/)).toBeInTheDocument();
  });

  it('releases the hold (quantity 0) and removes the line on trash click', () => {
    render(<CartItemList />);
    fireEvent.click(screen.getByRole('button', { name: /remover/i }));
    expect(mockReserve).toHaveBeenCalledWith({ productId: '1', quantity: 0 });
    expect(mockRemoveItem).toHaveBeenCalledWith('1');
  });

  it('releases the hold when the stepper decrements a 1-qty line to nothing', () => {
    setCart(1);
    render(<CartItemList />);
    fireEvent.click(screen.getByRole('button', { name: '-' }));
    expect(mockReserve).toHaveBeenCalledWith({ productId: '1', quantity: 0 });
    expect(mockRemoveItem).toHaveBeenCalledWith('1');
  });

  it('reserves the next unit and advances the stepper on a full grant', async () => {
    mockReserve.mockResolvedValue({ batchId: 'b1', granted: 3, requested: 3, expiresAt: 'x', shortfall: 0 });
    jest.useFakeTimers();
    render(<CartItemList />);

    fireEvent.click(screen.getByRole('button', { name: '+' }));
    await waitFor(() => expect(mockReserve).toHaveBeenCalledWith({ productId: '1', quantity: 3 }));

    expect(await screen.findByText('3')).toBeInTheDocument();
    jest.advanceTimersByTime(300);
    expect(mockUpdateQuantity).toHaveBeenCalledWith('1', 3);
    jest.useRealTimers();
  });

  it('disables the steppers while a reserve is in flight so rapid "+" taps issue one request', async () => {
    let resolveReserve!: (v: unknown) => void;
    mockReserve.mockImplementation(() => new Promise((r) => { resolveReserve = r; }));
    render(<CartItemList />);

    const plus = screen.getByRole('button', { name: '+' });
    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.click(plus);

    expect(mockReserve).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(plus).toBeDisabled();
      expect(screen.getByRole('button', { name: '-' })).toBeDisabled();
      expect(screen.getByRole('button', { name: /remover/i })).toBeDisabled();
    });

    resolveReserve({ batchId: 'b1', granted: 3, requested: 3, expiresAt: 'x', shortfall: 0 });
    await waitFor(() => expect(plus).not.toBeDisabled());
    expect(mockReserve).toHaveBeenCalledTimes(1);
  });

  it('shows no per-line availability warning or adjust/remove offer', () => {
    setCart(3);
    render(<CartItemList />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ajustar para/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover item' })).not.toBeInTheDocument();
  });

  it('follows a line lowered in the store (reserving again) instead of writing the old quantity back', () => {
    setCart(3);
    jest.useFakeTimers();
    const { rerender } = render(<CartItemList />);

    setCart(1);
    rerender(<CartItemList />);
    jest.advanceTimersByTime(300);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(mockUpdateQuantity).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('uses a transparent bordered section', () => {
    const { container } = render(<CartItemList />);
    expect(container.firstElementChild).toHaveClass('bg-transparent');
    expect(container.firstElementChild).not.toHaveClass('bg-surface');
  });

  it('caps the stepper and shows "Apenas N unidades disponíveis" on a clamped grant', async () => {
    mockReserve.mockResolvedValue({ batchId: 'b1', granted: 2, requested: 3, expiresAt: 'x', shortfall: 1 });
    render(<CartItemList />);

    fireEvent.click(screen.getByRole('button', { name: '+' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Apenas 2 unidades disponíveis');
    // Line stays at 2.
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  // storefront-links-and-cards U-18.
  it('links the line\'s image and name to its product', () => {
    render(<CartItemList />);
    const links = screen.getAllByRole('link', { name: 'Product 1' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/produtos/produto-1');
  });

  it('Scenario: line saved before slugs existed - links by id', () => {
    setCart(1, null);
    render(<CartItemList />);
    const links = screen.getAllByRole('link', { name: 'Product 1' });
    for (const link of links) expect(link).toHaveAttribute('href', '/produtos/1');
  });

  // fix-cart-reprices-after-batch-launch: the line shows what the server will charge.
  it('shows the line at the unit price of the latest quote, and the stored price without one', () => {
    const { rerender } = render(<CartItemList />);
    expect(screen.getByText(/200,00/)).toBeInTheDocument();

    rerender(<CartItemList quotedUnitPrices={{ '1': 130 }} />);

    expect(screen.getAllByText(/130,00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/260,00/)).toBeInTheDocument(); // 2 x 130
    expect(screen.queryByText(/200,00/)).not.toBeInTheDocument();
  });
});

