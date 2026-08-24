import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { CartItemList } from '../CartItemList';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/store/useCartStore');

describe('CartItemList', () => {
  const mockUpdateQuantity = jest.fn();
  const mockRemoveItem = jest.fn();

  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [
        {
          productId: '1',
          name: 'Product 1',
          category: 'Cat 1',
          image: '/img.jpg',
          price: 100,
          quantity: 2,
        },
      ],
      updateQuantity: mockUpdateQuantity,
      removeItem: mockRemoveItem,
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('renders correctly', () => {
    render(<CartItemList />);
    expect(screen.getByText('Product 1')).toBeInTheDocument();
    expect(screen.getByText('Cat 1')).toBeInTheDocument();
    expect(screen.getByText(/200,00/)).toBeInTheDocument();
  });

  it('removes item when quantity is 1 and minus is clicked', () => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [{ productId: '1', name: 'Product 1', category: 'Cat 1', image: '/img.jpg', price: 100, quantity: 1 }],
      updateQuantity: mockUpdateQuantity,
      removeItem: mockRemoveItem,
    });
    render(<CartItemList />);
    const minusBtn = screen.getByRole('button', { name: /-/i });
    fireEvent.click(minusBtn);
    expect(mockRemoveItem).toHaveBeenCalledWith('1');
  });

  it('updates quantity with debounce', () => {
    jest.useFakeTimers();
    render(<CartItemList />);
    
    const plusBtn = screen.getByRole('button', { name: /\+/i });
    fireEvent.click(plusBtn);
    fireEvent.click(plusBtn);
    fireEvent.click(plusBtn);

    expect(mockUpdateQuantity).not.toHaveBeenCalled();

    jest.advanceTimersByTime(300);

    expect(mockUpdateQuantity).toHaveBeenCalledWith('1', 5); // 2 + 3
    jest.useRealTimers();
  });
});
