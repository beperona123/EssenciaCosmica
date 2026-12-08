import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OrderSummary } from '../OrderSummary';
import { ShippingOptions } from '../ShippingOptions';
import { useOrderQuote } from '../../hooks/useOrderQuote';
import { useCartStore } from '@/store/useCartStore';
import { useCartReservations } from '../../hooks/useCartReservations';
import { appToast } from '@/lib/toast';

jest.mock('@/store/useCartStore');
jest.mock('../../hooks/useCartReservations');

const RESERVED = { status: 'reserved', secondsLeft: 600, ttlSeconds: 900, reserveAgain: jest.fn() };

beforeEach(() => {
  (useCartReservations as jest.Mock).mockReturnValue(RESERVED);
});

/** The cart page wiring: one quote state shared by the Entrega section and the summary. */
function Checkout(props: { onPendingOrderExists?: (err: unknown) => boolean; onFinish?: () => void; onOrderPlaced?: (id: string, lines: Array<{ productId: string; quantity: number }>) => void; isAuthenticated?: boolean }) {
  const isAuthenticated = props.isAuthenticated ?? true;
  const quote = useOrderQuote(isAuthenticated);
  return (
    <>
      {isAuthenticated && <ShippingOptions quote={quote} />}
      <OrderSummary
        quote={quote}
        onFinish={props.onFinish ?? jest.fn()}
        onOrderPlaced={props.onOrderPlaced ?? jest.fn()}
        onPendingOrderExists={props.onPendingOrderExists ?? jest.fn().mockReturnValue(false)}
        isAuthenticated={isAuthenticated}
      />
    </>
  );
}

const CART = {
  items: [{ productId: 'p1', name: 'Óleo', category: 'Óleo', image: '/img.jpg', price: 100, quantity: 1 }],
  checkoutShippingCost: null,
  selectedAddressId: 'addr-1',
};

const PAC_OPTION = { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 10, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false };
const SEDEX_OPTION = { serviceId: 2, name: 'SEDEX', carrier: 'Correios', price: 25, deliveryDays: 2, deliveryRangeMin: 1, deliveryRangeMax: 2, estimated: false };

function mockQuoteFetch(
  handleRequest: (body: { couponCodes: string[]; shippingServiceId?: number }) =>
    { applied: unknown[]; rejected?: unknown[]; discount: number; shippingServiceId?: number; shippingOptions?: unknown[]; shippingEstimated?: boolean } | null,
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
            rejected: outcome.rejected ?? [],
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

    render(<Checkout />);

    await waitFor(() => expect(screen.getByText('R$ 100,00')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'VALIDO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));

    await waitFor(() => expect(screen.getByText('Cupom VALIDO')).toBeInTheDocument());
    expect(screen.getAllByText('- R$ 15,00').length).toBeGreaterThanOrEqual(1);
  });

  it('shows an automatic promotion by its title, not as a coupon', async () => {
    mockQuoteFetch(() => ({
      applied: [{ promotionId: 'auto-1', code: null, name: 'Frete de lançamento', appliedAmount: 10 }],
      discount: 10,
    }));

    render(<Checkout />);

    await waitFor(() => expect(screen.getByText('Desconto Frete de lançamento')).toBeInTheDocument());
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

    render(<Checkout />);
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

    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 100,00')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'INVALIDO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));

    await waitFor(() => expect(screen.queryByText(/Cupom/)).not.toBeInTheDocument());
    // Total stays the pre-coupon figure.
    expect(screen.getByText('R$ 110,00')).toBeInTheDocument();
  });
});

describe('OrderSummary — coupon feedback dialog (checkout-coupon-feedback)', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['MINIMUM_SUBTOTAL', 400, 'O cupom CUPOM20 vale para compras a partir de R$ 400,00.'],
    ['MINIMUM_QUANTITY', 3, 'O cupom CUPOM20 vale para compras com pelo menos 3 unidades.'],
    ['MINIMUM_QUANTITY', 1, 'O cupom CUPOM20 vale para compras com pelo menos 1 unidade.'],
    ['USAGE_LIMIT', 1, 'O cupom CUPOM20 atingiu o limite de usos.'],
    ['EXPIRED', null, 'O cupom CUPOM20 está fora do período de validade.'],
  ])('explains a %s rejection (threshold %s) in a dialog and applies nothing', async (reason, threshold, copy) => {
    mockQuoteFetch((body) => ({
      applied: [],
      discount: 0,
      rejected: body.couponCodes.length ? [{ code: 'CUPOM20', reason, threshold }] : [],
    }));

    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'cupom20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));

    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(screen.queryByText('Cupom CUPOM20')).not.toBeInTheDocument();
    expect(screen.getByText('R$ 110,00')).toBeInTheDocument();
  });

  it('removes an applied coupon that stops applying and says why', async () => {
    let cart = CART;
    (useCartStore as unknown as jest.Mock).mockImplementation(() => cart);
    mockQuoteFetch((body) =>
      body.couponCodes.length && cart.items.length === 1
        ? { applied: [{ promotionId: 'p1', code: 'CUPOM20', name: 'Vinte', appliedAmount: 20 }], discount: 20 }
        : { applied: [], discount: 0, rejected: body.couponCodes.length ? [{ code: 'CUPOM20', reason: 'MINIMUM_SUBTOTAL', threshold: 400 }] : [] },
    );

    const view = render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Cupom de desconto'), { target: { value: 'CUPOM20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));
    await waitFor(() => expect(screen.getByText('Cupom CUPOM20')).toBeInTheDocument());

    // The cart changes: the next quote rejects the coupon the buyer had applied.
    cart = { ...CART, items: [...CART.items, { ...CART.items[0], productId: 'p2' }] };
    view.rerender(<Checkout />);

    expect(await screen.findByText('O cupom CUPOM20 vale para compras a partir de R$ 400,00.')).toBeInTheDocument();
    expect(screen.queryByText('Cupom CUPOM20')).not.toBeInTheDocument();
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

    render(<Checkout />);

    await waitFor(() => expect(screen.getByRole('radio', { name: /Correios PAC/ })).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /Correios SEDEX/ })).toBeInTheDocument();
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

    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('radio', { name: /Correios SEDEX/ }));

    await waitFor(() => expect(screen.getByText('R$ 125,00')).toBeInTheDocument());
  });

  it('shows a single option as a line, without a radio, with its final price', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0, shippingOptions: [PAC_OPTION] }));

    render(<Checkout />);

    await waitFor(() => expect(screen.getByText('Correios PAC')).toBeInTheDocument());
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText('Chega em 4 a 6 dias úteis. Esse é o valor final do frete.')).toBeInTheDocument();
    // Summary freight line carries the same price.
    expect(screen.getAllByText('R$ 10,00').length).toBeGreaterThanOrEqual(2);
  });

  it('shows the per-state fallback as a final price, never as an estimate', async () => {
    mockQuoteFetch(() => ({
      applied: [],
      discount: 0,
      shippingOptions: [{ serviceId: 0, name: 'Entrega padrão', carrier: null, price: 20, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true }],
      shippingEstimated: true,
    }));

    render(<Checkout />);

    await waitFor(() => expect(screen.getByText('Entrega padrão')).toBeInTheDocument());
    expect(screen.getByText('Prazo confirmado quando o pedido for despachado. Esse é o valor final do frete.')).toBeInTheDocument();
    expect(screen.queryByText(/estimad/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pode mudar/i)).not.toBeInTheDocument();
  });

  it('shows zero freight as "Grátis" in the option and the summary line', async () => {
    mockQuoteFetch(() => ({
      applied: [],
      discount: 0,
      shippingOptions: [{ serviceId: 0, name: 'Entrega padrão', carrier: null, price: 0, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true }],
      shippingEstimated: true,
    }));

    render(<Checkout />);

    await waitFor(() => expect(screen.getAllByText('Grátis')).toHaveLength(2));
    expect(screen.queryByText('R$ 0,00')).not.toBeInTheDocument();
  });

  it('sends the selected shippingServiceId when placing the order', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0, shippingOptions: [PAC_OPTION, SEDEX_OPTION] }));
    const onOrderPlaced = jest.fn();

    render(<Checkout onOrderPlaced={onOrderPlaced} />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('radio', { name: /Correios SEDEX/ }));
    await waitFor(() => expect(screen.getByText('R$ 125,00')).toBeInTheDocument());

    (axios.post as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/orders') return Promise.resolve({ data: { data: { id: 'order-1' } } });
      return Promise.reject(new Error('unexpected call'));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    // The submitted lines ride along: they, not the cart at reply time, are what was ordered.
    await waitFor(() => expect(onOrderPlaced).toHaveBeenCalledWith('order-1', [{ productId: 'p1', quantity: 1 }]));
    expect(axios.post).toHaveBeenCalledWith(
      '/api/orders',
      expect.objectContaining({ shippingServiceId: 2 }),
      expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
    );
  });
});

describe('OrderSummary — reservation ring and pay gating', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
    mockQuoteFetch(() => ({ applied: [], discount: 0 }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the reservation ring below the pay button', async () => {
    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    const pay = screen.getByRole('button', { name: 'Realizar Pagamento' });
    const ring = screen.getByTestId('reservation-ring');
    expect(pay.compareDocumentPosition(ring) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Seus itens estão reservados')).toBeInTheDocument();
    expect(pay).not.toBeDisabled();
  });

  it('disables paying while the cart is unreserved, leaving the choice to the expiry dialog', async () => {
    const reserveAgain = jest.fn().mockResolvedValue({ kind: 'full' });
    (useCartReservations as jest.Mock).mockReturnValue({ status: 'unreserved', secondsLeft: 0, ttlSeconds: 900, reserveAgain });

    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    expect(screen.getByRole('button', { name: 'Realizar Pagamento' })).toBeDisabled();
    expect(screen.queryByText('Sua reserva acabou')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reservar novamente' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('reservation-ring')).not.toBeInTheDocument();
  });

  // checkout-order-handoff: the last order took its lines out of the cart, so
  // a new cart can be paid; a notice links to the order still awaiting payment.
  it('with an order awaiting payment, a new cart can still be paid and the notice links to that order', async () => {
    mockQuoteFetch(() => ({ applied: [], discount: 0 }));
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      ...CART,
      pendingOrder: { id: 'ord-9', placedAt: new Date().toISOString(), expiresAt: null, lines: [] },
    });

    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());

    expect(screen.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled();
    expect(screen.getByText('Seu último pedido está esperando por você')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pagar pedido' })).toHaveAttribute('href', '/perfil/pedidos/ord-9');
    expect(screen.queryByText('Você tem um pedido aguardando pagamento')).not.toBeInTheDocument();
  });

  it('uses a transparent bordered section', async () => {
    const { container } = render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());
    const summary = screen.getByText('Resumo do Pedido').closest('div.border');
    expect(summary).toHaveClass('bg-transparent');
    expect(screen.getByText('Entrega').closest('section')).toHaveClass('bg-transparent');
    expect(container.innerHTML).not.toContain('bg-surface ');
  });
});

describe('OrderSummary — payment waits for a quoted service (checkout-quote-and-address-guards)', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function deferredQuote() {
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const quoteBody = (shipping = 10) => ({
    data: {
      data: {
        subtotal: 100,
        shipping,
        shippingServiceId: 1,
        shippingOptions: [PAC_OPTION],
        shippingEstimated: false,
        applied: [],
        discount: 0,
        total: 100 + shipping,
      },
    },
  });

  it('keeps "Realizar Pagamento" disabled with a pending label, and the totals read "calculando…", until the quote arrives', async () => {
    const pending = deferredQuote();
    (axios.post as jest.Mock).mockImplementation(() => pending.promise);
    render(<Checkout />);

    const pay = await screen.findByRole('button', { name: /calculando frete/i });
    expect(pay).toBeDisabled();
    expect(screen.getAllByText('calculando…').length).toBeGreaterThan(0);
    expect(screen.queryByText('R$ 100,00', { selector: '.font-bold' })).not.toBeInTheDocument();

    pending.resolve(quoteBody());
    const ready = await screen.findByRole('button', { name: 'Realizar Pagamento' });
    expect(ready).toBeEnabled();
    expect(screen.queryByText('calculando…')).not.toBeInTheDocument();
  });

  it('a failed quote shows an error with "Tentar de novo", keeps payment disabled, and a retry recovers', async () => {
    (axios.post as jest.Mock)
      .mockImplementationOnce(() => Promise.reject({ response: { status: 502, data: { error: 'falhou' } } }))
      .mockImplementation(() => Promise.resolve(quoteBody()));
    render(<Checkout />);

    expect(await screen.findByText('Não foi possível calcular o frete.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /realizar pagamento|calculando frete/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled();
    expect(screen.queryByText('Não foi possível calcular o frete.')).not.toBeInTheDocument();
  });

  it('discards a quote for the previous address that arrives after the address changed', async () => {
    const first = deferredQuote();
    const second = deferredQuote();
    (axios.post as jest.Mock).mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const { rerender } = render(<Checkout />);

    (useCartStore as unknown as jest.Mock).mockReturnValue({ ...CART, selectedAddressId: 'addr-2' });
    rerender(<Checkout />);

    second.resolve(quoteBody(25));
    await screen.findByRole('button', { name: 'Realizar Pagamento' });
    first.resolve(quoteBody(10));
    await waitFor(() => expect(screen.getAllByText('R$ 125,00').length).toBeGreaterThan(0));
    expect(screen.queryByText('R$ 110,00')).not.toBeInTheDocument();
  });
});

describe('OrderSummary — the confirmed total (fix-cart-reprices-after-batch-launch)', () => {
  const lineAt = (unitPrice: number) => ({ productId: 'p1', batchId: 'b1', quantity: 1, unitPrice });
  const quoteOf = (total: number, unitPrice: number) => ({
    subtotal: unitPrice,
    shipping: 10,
    shippingServiceId: 1,
    shippingOptions: [PAC_OPTION],
    shippingEstimated: false,
    applied: [],
    discount: 0,
    total,
    lines: [lineAt(unitPrice)],
  });
  const orderCalls = () => (axios.post as jest.Mock).mock.calls.filter(([url]) => url === '/api/orders');

  beforeEach(() => {
    (axios.post as jest.Mock).mockReset(); // call history from earlier describes must not count here
    (useCartStore as unknown as jest.Mock).mockReturnValue(CART);
    (axios.post as jest.Mock).mockImplementation((url: string) =>
      url === '/api/orders/quote' ? Promise.resolve({ data: { data: quoteOf(90, 80) } }) : Promise.reject(new Error('unexpected call')),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const priceChanged = (total: number, unitPrice: number) => ({
    response: {
      status: 409,
      data: { error: 'O preço mudou. Confira o novo total antes de pagar.', code: 'PRICE_CHANGED', details: { quote: quoteOf(total, unitPrice) } },
    },
  });

  it('submits the total on screen as expectedTotal', async () => {
    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 90,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockResolvedValue({ data: { data: { id: 'order-1' } } });

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() =>
      expect(axios.post).toHaveBeenCalledWith(
        '/api/orders',
        expect.objectContaining({ expectedTotal: 90 }),
        expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
      ),
    );
  });

  it('on PRICE_CHANGED shows the refreshed total, places nothing, and needs a new click at the new total', async () => {
    const onOrderPlaced = jest.fn();
    render(<Checkout onOrderPlaced={onOrderPlaced} />);
    await waitFor(() => expect(screen.getByText('R$ 90,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockRejectedValueOnce(priceChanged(110, 100));

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());
    expect(onOrderPlaced).not.toHaveBeenCalled();
    expect(orderCalls()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled();

    (axios.post as jest.Mock).mockResolvedValueOnce({ data: { data: { id: 'order-2' } } });
    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() => expect(onOrderPlaced).toHaveBeenCalledWith('order-2', [{ productId: 'p1', quantity: 1 }]));
    expect(axios.post).toHaveBeenLastCalledWith(
      '/api/orders',
      expect.objectContaining({ expectedTotal: 110 }),
      expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
    );
    const calls = orderCalls();
    expect(calls[0][2].headers['Idempotency-Key']).not.toBe(calls[1][2].headers['Idempotency-Key']);
  });

  it('on PENDING_ORDER_EXISTS hands the refusal to the pending-order modal instead of an error toast', async () => {
    const toastError = jest.spyOn(appToast, 'error').mockImplementation(() => undefined as never);
    const refusal = { response: { status: 409, data: { error: 'Você já tem um pedido aguardando pagamento.', code: 'PENDING_ORDER_EXISTS', details: { orderId: 'o-1', total: 92, payBy: null } } } };
    const onPendingOrderExists = jest.fn().mockReturnValue(true);
    const onOrderPlaced = jest.fn();
    render(<Checkout onPendingOrderExists={onPendingOrderExists} onOrderPlaced={onOrderPlaced} />);
    await waitFor(() => expect(screen.getByText('R$ 90,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockRejectedValueOnce(refusal);

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() => expect(onPendingOrderExists).toHaveBeenCalledWith(refusal));
    expect(onOrderPlaced).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled();
    toastError.mockRestore();
  });

  it('shows the error toast when the modal does not claim the refusal', async () => {
    const toastError = jest.spyOn(appToast, 'error').mockImplementation(() => undefined as never);
    const onPendingOrderExists = jest.fn().mockReturnValue(false);
    render(<Checkout onPendingOrderExists={onPendingOrderExists} />);
    await waitFor(() => expect(screen.getByText('R$ 90,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockRejectedValueOnce({ response: { status: 500, data: { error: 'Falhou', code: 'INTERNAL' } } });

    fireEvent.click(screen.getByRole('button', { name: 'Realizar Pagamento' }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Falhou'));
    toastError.mockRestore();
  });

  it('shows each line at the unit price of the latest quote, not the price it was added at', async () => {
    (axios.post as jest.Mock).mockImplementation((url: string) =>
      url === '/api/orders/quote' ? Promise.resolve({ data: { data: quoteOf(110, 100) } }) : Promise.reject(new Error('unexpected call')),
    );
    render(<Checkout />);

    await waitFor(() => expect(screen.getByText('R$ 110,00')).toBeInTheDocument());
    expect(screen.getByText('1 x R$ 100,00')).toBeInTheDocument();
  });

  it('double-clicking the pay button sends one order request', async () => {
    render(<Checkout />);
    await waitFor(() => expect(screen.getByText('R$ 90,00')).toBeInTheDocument());
    (axios.post as jest.Mock).mockImplementation(() => new Promise(() => {})); // pending forever

    const pay = screen.getByRole('button', { name: 'Realizar Pagamento' });
    fireEvent.click(pay);
    fireEvent.click(pay);

    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect(screen.getByRole('button', { name: /Realizar Pagamento/ })).toBeDisabled();
  });
});
