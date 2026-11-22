import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';

const mockPush = jest.fn();
// Stable, like Next's own router (the page's fetch depends on it).
const mockRouter = { push: mockPush, replace: jest.fn(), prefetch: jest.fn() };
let mockSearch = '';
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
const mockLogout = jest.fn().mockResolvedValue(undefined);
jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ logout: mockLogout }),
}));
const panelProps: Array<Record<string, unknown>> = [];
jest.mock('@/features/checkout/components/PixPaymentPanel', () => ({
  PixPaymentPanel: (props: Record<string, unknown>) => {
    panelProps.push(props);
    return <div data-testid="pix-panel" />;
  },
}));

const mockRebuy = jest.fn();
jest.mock('@/features/checkout/lib/rebuyOrder', () => ({
  rebuyOrder: (...args: unknown[]) => mockRebuy(...args),
}));

import { ProfileOrderPage } from './ProfileOrderPage';
import { useCartStore } from '@/store/useCartStore';

const mockGet = axios.get as jest.Mock;
const mockPost = axios.post as jest.Mock;
const mockToastWarning = jest.fn();
const mockToastError = jest.fn();
jest.mock('@/lib/toast', () => ({ appToast: { warning: (m: string) => mockToastWarning(m), error: (m: string) => mockToastError(m), success: jest.fn() } }));

function order(status: string, extra: Record<string, unknown> = {}) {
  return {
    data: {
      data: {
        id: 'order-1',
        status,
        subtotal: 100,
        shipping: 10,
        discount: 0,
        total: 110,
        orderItems: [],
        promotions: [],
        createdAt: new Date().toISOString(),
        cancellationReason: null,
        ...extra,
      },
    },
  };
}

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockToastWarning.mockClear();
  mockToastError.mockClear();
  mockPush.mockClear();
  mockLogout.mockClear();
  panelProps.length = 0;
  mockSearch = '';
  mockRebuy.mockReset();
  mockRebuy.mockResolvedValue({ kind: 'full' });
});

// As the API returns it, and as the page hands it to rebuyOrder (mapApiOrder).
const API_ITEM = { productId: 'p1', productName: 'Óleo', productCategory: 'Óleo', quantity: 2, price: '80' };
const ITEM = { productId: 'p1', name: 'Óleo', category: 'Óleo', quantity: 2, unitPrice: 80 };

describe('ProfileOrderPage (customer-order-lifecycle "The profile order detail is the order page")', () => {
  it('shows the Pix payment inline for an order awaiting payment, and refreshes the order once it is paid', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT'))
      .mockResolvedValue(order('PAYMENT_APPROVED'));
    render(<ProfileOrderPage orderId="order-1" />);

    expect(await screen.findByTestId('pix-panel')).toBeInTheDocument();
    expect(panelProps.at(-1)).toMatchObject({ orderId: 'order-1', mode: 'resume', showDeadline: true });

    await act(async () => {
      (panelProps.at(-1)!.onConfirmed as () => void)();
    });
    expect(await screen.findByText('Pagamento confirmado')).toBeInTheDocument();
    expect(screen.queryByTestId('pix-panel')).not.toBeInTheDocument();
  });

  it('a new order after the charge expired buys the same items again and goes to the cart', async () => {
    mockGet.mockResolvedValue(order('AWAITING_PAYMENT', { orderItems: [API_ITEM] }));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');

    await act(async () => {
      (panelProps.at(-1)!.onNewOrder as () => void)();
    });
    expect(mockRebuy).toHaveBeenCalledWith('order-1', [ITEM]);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/carrinho'));
  });

  it('shows the confirmed state for a paid order, with no Pix panel', async () => {
    mockGet.mockResolvedValue(order('SHIPPED'));
    render(<ProfileOrderPage orderId="order-1" />);

    expect(await screen.findByText('Pagamento confirmado')).toBeInTheDocument();
    expect(screen.queryByTestId('pix-panel')).not.toBeInTheDocument();
  });

  it('shows the reason and "Comprar novamente" for a cancelled order, which reserves its lines and opens the cart', async () => {
    mockGet.mockResolvedValue(order('CANCELLED', { cancellationReason: 'O pagamento do pedido não foi confirmado', orderItems: [API_ITEM] }));
    render(<ProfileOrderPage orderId="order-1" />);

    expect(await screen.findByText('O pagamento do pedido não foi confirmado')).toBeInTheDocument();
    expect(screen.queryByTestId('pix-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('Seus itens continuam no carrinho.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Comprar novamente' }));
    expect(mockRebuy).toHaveBeenCalledWith('order-1', [ITEM]);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/carrinho'));
  });

  it('"Comprar novamente" adds the lines once under a double click', async () => {
    let finish!: () => void;
    mockRebuy.mockReturnValue(new Promise((resolve) => { finish = () => resolve({ kind: 'full' }); }));
    mockGet.mockResolvedValue(order('CANCELLED', { orderItems: [API_ITEM] }));
    render(<ProfileOrderPage orderId="order-1" />);

    const button = await screen.findByRole('button', { name: 'Comprar novamente' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mockRebuy).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  });

  it('shows one not-found state for an unknown or another account’s order', async () => {
    mockGet.mockRejectedValue({ response: { status: 404 } });
    render(<ProfileOrderPage orderId="order-1" />);

    expect(await screen.findByText('Pedido não encontrado')).toBeInTheDocument();
    expect(screen.getByText(/pode pertencer a outra conta/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver meus pedidos' })).toHaveAttribute('href', '/perfil/pedidos');
    expect(screen.queryByText('Subtotal')).not.toBeInTheDocument();
  });

  it('"Entrar com outra conta" signs out and returns to this order after the next login', async () => {
    mockGet.mockRejectedValue({ response: { status: 404 } });
    render(<ProfileOrderPage orderId="order-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Entrar com outra conta' }));

    await waitFor(() => expect(mockLogout).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent('/perfil/pedidos/order-1')}`),
    );
  });

  it('sends a signed-out visitor to login, returning to this order', async () => {
    mockGet.mockRejectedValue({ response: { status: 401 } });
    render(<ProfileOrderPage orderId="order-1" />);

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent('/perfil/pedidos/order-1')}`),
    );
  });

  it('opens the replacement order at its own URL', async () => {
    mockGet.mockResolvedValue(order('REPLACED', { replacedByOrderId: 'order-2' }));
    render(<ProfileOrderPage orderId="order-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'ver pedido #order-2' }));
    expect(mockPush).toHaveBeenCalledWith('/perfil/pedidos/order-2');
  });
  it('a failed charge request offers a retry instead of a spinner that never ends', async () => {
    mockGet.mockResolvedValue(order('AWAITING_PAYMENT'));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');
    const mounts = panelProps.length;

    act(() => {
      (panelProps.at(-1)!.onChargeError as () => void)();
    });
    expect(await screen.findByText('Não foi possível gerar o código Pix.')).toBeInTheDocument();
    expect(screen.queryByTestId('pix-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByTestId('pix-panel')).toBeInTheDocument();
    expect(panelProps.length).toBeGreaterThan(mounts);
  });

  it('when the charge expires on the page, its expired screen stays and the rest of the order refreshes to cancelled', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT'))
      .mockResolvedValue(order('CANCELLED', { cancellationReason: 'O pagamento do pedido não foi confirmado' }));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');
    const mounts = panelProps.length;

    await act(async () => {
      (panelProps.at(-1)!.onExpired as () => void)();
    });
    // The order itself reflects the cancellation (reason in the totals card)…
    expect(await screen.findByText('O pagamento do pedido não foi confirmado')).toBeInTheDocument();
    // …while the panel, not a second block, keeps showing "O tempo para pagar acabou" (pix-payment-screen "Charge expired").
    expect(screen.getByTestId('pix-panel')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pedido cancelado' })).not.toBeInTheDocument();
    expect(panelProps.at(-1)!.orderId).toBe('order-1');
    expect(panelProps.length).toBeGreaterThan(mounts); // re-rendered, same key: not remounted
  });

  it('the back arrow returns to the list page the buyer came from (D2)', async () => {
    mockSearch = 'page=3&limit=50';
    mockGet.mockResolvedValue(order('SHIPPED'));
    render(<ProfileOrderPage orderId="order-1" />);

    expect(await screen.findByRole('link', { name: 'Voltar para meus pedidos' })).toHaveAttribute(
      'href',
      '/perfil/pedidos?page=3&limit=50',
    );
  });
  it('an order paid and then cancelled by the store while the page is open shows "Pedido cancelado"', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT'))
      .mockResolvedValue(order('CANCELLED', { cancellationReason: 'Cancelado pela loja' }));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');

    await act(async () => {
      (panelProps.at(-1)!.onUnexpectedStatus as () => void)();
    });
    expect(await screen.findByRole('heading', { name: 'Pedido cancelado' })).toBeInTheDocument();
    expect(screen.queryByTestId('pix-panel')).not.toBeInTheDocument();
  });

  it('a session that expired on this page returns to it with the list page kept', async () => {
    mockSearch = 'page=3';
    mockGet.mockRejectedValue({ response: { status: 401 } });
    render(<ProfileOrderPage orderId="order-1" />);
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent('/perfil/pedidos/order-1?page=3')}`),
    );
  });
});

describe('ProfileOrderPage — the cart waiting on this order (cart-stock-reservation)', () => {
  const LINE = { productId: 'p1', name: 'Óleo', category: 'c', image: 'i', price: 10, quantity: 1 };
  const pending = { id: 'order-1', placedAt: new Date().toISOString(), expiresAt: null, lines: [{ productId: 'p1', quantity: 1 }] };

  // checkout-order-handoff: the order's lines left the cart when it was placed;
  // what the cart holds now is a new purchase and is never touched here.
  it('a paid order clears the notice and leaves the new cart alone', async () => {
    useCartStore.setState({ items: [LINE], pendingOrder: pending });
    mockGet.mockResolvedValue(order('PAYMENT_APPROVED'));
    render(<ProfileOrderPage orderId="order-1" />);

    await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('a cancelled order clears the notice and leaves the new cart alone', async () => {
    useCartStore.setState({ items: [LINE], pendingOrder: pending });
    mockGet.mockResolvedValue(order('CANCELLED'));
    render(<ProfileOrderPage orderId="order-1" />);

    await waitFor(() => expect(useCartStore.getState().pendingOrder).toBeNull());
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('buying again after the charge expired on the page works while the order re-read is in flight', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT', { orderItems: [API_ITEM] }))
      .mockReturnValueOnce(new Promise(() => {}));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');

    act(() => {
      (panelProps.at(-1)!.onExpired as () => void)();
    });
    await act(async () => {
      (panelProps.at(-1)!.onNewOrder as () => void)();
    });

    expect(mockRebuy).toHaveBeenCalledWith('order-1', [ITEM]);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/carrinho'));
  });
});

describe('ProfileOrderPage — cancelling an unpaid order (checkout-pending-order-modal)', () => {
  const openConfirmation = async () => {
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByTestId('pix-panel');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    return screen.getByRole('dialog', { name: /Cancelar este pedido/ });
  };

  it('offers "Cancelar pedido" for an order awaiting payment, behind a confirmation that says the items are released', async () => {
    mockGet.mockResolvedValue(order('AWAITING_PAYMENT'));
    const dialog = await openConfirmation();
    expect(dialog).toHaveTextContent(/itens reservados/i);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it.each(['PAYMENT_APPROVED', 'CANCELLED'])('does not offer it for a %s order', async (status) => {
    mockGet.mockResolvedValue(order(status));
    render(<ProfileOrderPage orderId="order-1" />);
    await screen.findByRole('heading', { name: /Pagamento confirmado|Pedido cancelado/ });
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).not.toBeInTheDocument();
  });

  it('"Manter pedido" closes the confirmation without cancelling', async () => {
    mockGet.mockResolvedValue(order('AWAITING_PAYMENT'));
    await openConfirmation();
    fireEvent.click(screen.getByRole('button', { name: 'Manter pedido' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('confirming cancels once (even on a double click) and shows the cancelled order with "Comprar novamente"', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT'))
      .mockResolvedValue(order('CANCELLED', { cancellationReason: 'Cancelado pelo cliente' }));
    mockPost.mockResolvedValue({ data: { data: { id: 'order-1', status: 'CANCELLED' } } });
    await openConfirmation();

    const confirm = screen.getByRole('button', { name: 'Sim, cancelar pedido' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(await screen.findByRole('heading', { name: 'Pedido cancelado' })).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/api/orders/order-1/cancel');
    expect(screen.getByRole('button', { name: 'Comprar novamente' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('an order paid while the dialog was open is not cancelled: the page shows it paid and says why', async () => {
    mockGet
      .mockResolvedValueOnce(order('AWAITING_PAYMENT'))
      .mockResolvedValue(order('PAYMENT_APPROVED'));
    mockPost.mockRejectedValue({ response: { status: 409, data: { code: 'ORDER_NOT_CANCELLABLE', error: 'x' } } });
    await openConfirmation();

    fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar pedido' }));

    expect(await screen.findByText('Pagamento confirmado')).toBeInTheDocument();
    expect(mockToastWarning).toHaveBeenCalledWith(expect.stringMatching(/já foi pago/i));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a failed request keeps the order and the dialog, and can be retried', async () => {
    mockGet.mockResolvedValue(order('AWAITING_PAYMENT'));
    mockPost.mockRejectedValueOnce({ response: { status: 500, data: { code: 'INTERNAL', error: 'Falhou' } } });
    await openConfirmation();

    fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar pedido' }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('pix-panel')).toBeInTheDocument();

    mockPost.mockResolvedValueOnce({ data: { data: { id: 'order-1', status: 'CANCELLED' } } });
    mockGet.mockResolvedValue(order('CANCELLED'));
    fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar pedido' }));
    expect(await screen.findByRole('heading', { name: 'Pedido cancelado' })).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(2);
  });
});
