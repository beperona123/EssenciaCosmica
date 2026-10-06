import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { CartItemList } from '../CartItemList';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '../../hooks/useCartReservations';

jest.mock('@/store/useCartStore');
jest.mock('../../hooks/useCartReservations');

const mockReserve = jest.fn();
const mockUpdateQuantity = jest.fn();
const mockRemoveItem = jest.fn();

function setCart(quantity: number) {
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [
      {
        productId: '1',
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

  it('flags a line that lost stock after re-reserving, on its own row, with a one-tap fix', async () => {
    setCart(3);
    (useCartReservations as jest.Mock).mockReturnValue({
      reserve: mockReserve,
      shortfalls: [{ batchId: 'b1', productId: '1', requested: 3, granted: 2, short: 1 }],
    });
    mockReserve.mockResolvedValue({ batchId: 'b1', granted: 2, requested: 2, expiresAt: 'x', shortfall: 0 });
    jest.useFakeTimers();
    render(<CartItemList />);

    expect(screen.getByRole('alert')).toHaveTextContent('Só restam 2 unidades deste lote.');
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar para 2' }));

    await waitFor(() => expect(mockReserve).toHaveBeenCalledWith({ productId: '1', quantity: 2 }));
    expect(await screen.findByText('2')).toBeInTheDocument();
    jest.advanceTimersByTime(300);
    expect(mockUpdateQuantity).toHaveBeenCalledWith('1', 2);
    jest.useRealTimers();
  });

  it('a line whose batch sold out says so and offers to remove it', () => {
    (useCartReservations as jest.Mock).mockReturnValue({
      reserve: mockReserve,
      shortfalls: [{ batchId: 'b1', productId: '1', requested: 2, granted: 0, short: 2 }],
    });
    render(<CartItemList />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Este lote esgotou.');
    expect(alert).not.toHaveTextContent('Só restam');

    fireEvent.click(within(alert).getByRole('button', { name: 'Remover item' }));
    expect(mockReserve).toHaveBeenCalledWith({ productId: '1', quantity: 0 });
    expect(mockRemoveItem).toHaveBeenCalledWith('1');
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
});
