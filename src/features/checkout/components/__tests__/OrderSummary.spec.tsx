import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OrderSummary } from '../OrderSummary';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/store/useCartStore');

const CART = {
  items: [{ productId: 'p1', name: 'Óleo', category: 'Óleo', image: '/img.jpg', price: 100, quantity: 1 }],
  checkoutShippingCost: null,
  selectedAddressId: 'addr-1',
};

const PAC_OPTION = { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 10, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false };
const SEDEX_OPTION = { serviceId: 2, name: 'SEDEX', carrier: 'Correios', price: 25, deliveryDays: 2, deliveryRangeMin: 1, deliveryRangeMax: 2, estimated: false };

function mockQuoteFetch(
  handleRequest: (body: { couponCodes: string[]; shippingServiceId?: number }) =>
    { applied: unknown[]; discount: number; shippingServiceId?: number; shippingOptions?: unknown[]; shippingEstimated?: boolean } | null,
) {
  (axios.post as jest.Mock).mockImplementation((url: string, body: { couponCodes: string[]; shippingServiceId?: number }) => {
    if (url === '/api/orders/quote') {
      const outcome = handleRequest(body);
      if (!outcome) return Promise.reject({ response: { data: { error: 'bad' } } });
      const shippingOptions = outcome.shippingOptions ?? [PAC_OPTION];
      const shippingServiceId = outcome.shippingServiceId ?? body.shippingServiceId ?? (shippingOptions[0] as { serviceId: number }).serviceId;
      const chosen = shippingOptions.find((o) => (o as { serviceId: number }).serviceId === shippingServiceId) as { price: number } | undefined;
      const shipping = chosen?.price ?? 0;
      return Promise.resolve({
        data: {
          data: {
            subtotal: 100,
            shipping,
            shippingServiceId,
            shippingOptions,
            shippingEstimated: outcome.shippingEstimated ?? false,
            applied: outcome.applied,
            discount: outcome.discount,
            total: 100 + shipping - outcome.discount,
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
    mockQuoteFetch((body) =>
      body.couponCodes.includes('VALIDO')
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
          data: { data: { subtotal: 100, shipping: 10, shippingServiceId: 1, shippingOptions: [PAC_OPTION], shippingEstimated: false, applied: [], discount: 0, total: 110 } },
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

describe('OrderSummary — shipping service selection', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders a radio option per quoted service and defaults to the first', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0, shippingOptions: [PAC_OPTION, SEDEX_OPTION] }));

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);

    await waitFor(() => expect(screen.getByText(/Correios — PAC/)).toBeInTheDocument());
    expect(screen.getByText(/Correios — SEDEX/)).toBeInTheDocument();
    // PAC (10) is the default selection, so the total is 100 + 10.
    expect(screen.getByText('R$ 110,00')).toBeInTheDocument();
  });

  it('re-quotes and updates the total when the buyer selects a different shipping service', async () => {
    mockQuoteFetch((body) => ({
      applied: [],
      discount: 0,
      shippingOptions: [PAC_OPTION, SEDEX_OPTION],
      shippingServiceId: body.shippingServiceId,
    }));

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('radio', { name: /Correios — SEDEX/ }));

    await waitFor(() => expect(screen.getByText('R$ 125,00')).toBeInTheDocument());
  });

  it('shows the estimated-freight note when the quoted option is the flat fallback', async () => {
    mockQuoteFetch(() => ({
      applied: [],
      discount: 0,
      shippingOptions: [{ serviceId: 0, name: 'Frete padrão', carrier: null, price: 20, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true }],
      shippingEstimated: true,
    }));

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={jest.fn()} isAuthenticated />);

    await waitFor(() => expect(screen.getByText('Frete estimado — o valor pode mudar')).toBeInTheDocument());
  });

  it('sends the selected shippingServiceId when placing the order', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0, shippingOptions: [PAC_OPTION, SEDEX_OPTION] }));
    const onOrderPlaced = jest.fn();

    render(<OrderSummary onFinish={jest.fn()} onOrderPlaced={onOrderPlaced} isAuthenticated />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('radio', { name: /Correios — SEDEX/ }));
    await waitFor(() => expect(screen.getByText('R$ 125,00')).toBeInTheDocument());

    (axios.post as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/orders') return Promise.resolve({ data: { data: { id: 'order-1' } } });
      return Promise.reject(new Error('unexpected call'));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() => expect(onOrderPlaced).toHaveBeenCalledWith('order-1'));
    expect(axios.post).toHaveBeenCalledWith('/api/orders', expect.objectContaining({ shippingServiceId: 2 }));
  });
});
