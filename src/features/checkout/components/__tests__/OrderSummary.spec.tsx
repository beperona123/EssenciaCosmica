import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OrderSummary } from '../OrderSummary';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/store/useCartStore');

const CART = {
  items: [{ productId: 'p1', name: 'Óleo', category: 'Óleo', image: '/img.jpg', price: 100, quantity: 1 }],
  checkoutShippingCost: 10,
  selectedAddressId: 'addr-1',
};

function mockQuoteFetch(handleCoupon: (codes: string[]) => { applied: unknown[]; discount: number } | null) {
  (axios.post as jest.Mock).mockImplementation((url: string, body: { couponCodes: string[] }) => {
    if (url === '/api/orders/quote') {
      const outcome = handleCoupon(body.couponCodes);
      if (!outcome) return Promise.reject({ response: { data: { error: 'bad' } } });
      return Promise.resolve({
        data: {
          data: {
            subtotal: 100,
            shipping: 10,
            applied: outcome.applied,
            discount: outcome.discount,
            total: 100 + 10 - outcome.discount,
          },
        },
      });
    }
    return Promise.reject({ response: { data: { error: 'unexpected call' } } });
  });
}

describe('OrderSummary — coupon application', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accepts a valid coupon and shows its line in the breakdown', async () => {
    mockQuoteFetch((codes) =>
      codes.includes('VALIDO')
        ? { applied: [{ promotionId: 'promo-1', code: 'VALIDO', name: 'Promo', appliedAmount: 15 }], discount: 15 }
        : { applied: [], discount: 0 },
    );

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);

    await waitFor(() => expect(screen.getByText('R$ 100,00')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'VALIDO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));

    await waitFor(() => expect(screen.getByText(/Cupom Promo/)).toBeInTheDocument());
    expect(screen.getAllByText('- R$ 15,00').length).toBeGreaterThanOrEqual(1);
  });

  it('single-fires the coupon quote: three rapid clicks issue one /api/orders/quote', async () => {
    // Mount quote (no codes) resolves; a coupon attempt (>=1 code) hangs.
    (axios.post as jest.Mock).mockImplementation((url: string, body: { couponCodes: string[] }) => {
      if (url === '/api/orders/quote' && (body.couponCodes?.length ?? 0) === 0) {
        return Promise.resolve({
          data: { data: { subtotal: 100, shipping: 10, applied: [], discount: 0, total: 110 } },
        });
      }
      return new Promise(() => {}); // coupon attempt never resolves
    });

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockClear();

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'PROMO' } });
    const btn = screen.getByRole('button', { name: 'Inserir' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);

    expect(axios.post as jest.Mock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(btn).toBeDisabled());
  });

  it('rejects an invalid coupon and leaves the breakdown unchanged', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0 }));

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);
    await waitFor(() => expect(screen.getByText('R$ 100,00')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'INVALIDO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));

    await waitFor(() => expect(screen.queryByText(/Cupom/)).not.toBeInTheDocument());
    // Total stays the pre-coupon figure.
    expect(screen.getByText('R$ 110,00')).toBeInTheDocument();
  });
});
