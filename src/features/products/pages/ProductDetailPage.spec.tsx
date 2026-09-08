import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const push = jest.fn();
let paramId = 'prod_001_desejo';
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: paramId }),
  useRouter: () => ({ push }),
}));

jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/reusable/layout/Footer', () => ({ Footer: () => null }));
jest.mock('@/reusable/ui/RoughCard', () => ({
  RoughCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return { motion: new Proxy({}, { get: () => Div }) };
});

const addItem = jest.fn();
const updateQuantity = jest.fn();
let cartItems: Array<{ productId: string; quantity: number }> = [];
jest.mock('@/store/useCartStore', () => ({
  useCartStore: () => ({ addItem, updateQuantity, items: cartItems }),
}));

const reserve = jest.fn();
jest.mock('@/features/checkout/hooks/useCartReservations', () => ({
  useCartReservations: () => ({ reserve }),
}));

const toastSuccess = jest.fn();
const toastError = jest.fn();
jest.mock('@/lib/toast', () => ({ appToast: { success: (m: string) => toastSuccess(m), error: (m: string) => toastError(m) } }));

import { ProductDetailPage } from './ProductDetailPage';

beforeEach(() => {
  jest.clearAllMocks();
  cartItems = [];
  paramId = 'prod_001_desejo';
});

describe('ProductDetailPage add-to-cart reservation', () => {
  it('reserves one unit and adds it on a full grant', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    render(<ProductDetailPage />);

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() =>
      expect(reserve).toHaveBeenCalledWith({ productId: 'prod_001_desejo', quantity: 1 }),
    );
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({ productId: 'prod_001_desejo', quantity: 1 }));
    expect(toastSuccess).toHaveBeenCalledWith('Produto adicionado ao carrinho!');
  });

  it('shows "Apenas N unidades disponíveis" and does not add when the grant is 0', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 0, requested: 1, expiresAt: null, shortfall: 1 });
    render(<ProductDetailPage />);

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Apenas 0 unidades disponíveis'));
    expect(addItem).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('caps an existing line at the granted amount instead of adding more', async () => {
    cartItems = [{ productId: 'prod_001_desejo', quantity: 2 }];
    reserve.mockResolvedValue({ batchId: 'b1', granted: 2, requested: 3, expiresAt: 'x', shortfall: 1 });
    render(<ProductDetailPage />);

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() =>
      expect(reserve).toHaveBeenCalledWith({ productId: 'prod_001_desejo', quantity: 3 }),
    );
    expect(toastError).toHaveBeenCalledWith('Apenas 2 unidades disponíveis');
    expect(addItem).not.toHaveBeenCalled();
    expect(updateQuantity).not.toHaveBeenCalled();
  });

  it('routes to the cart after "Comprar agora" when something is reserved', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    render(<ProductDetailPage />);

    fireEvent.click(screen.getAllByRole('button', { name: /comprar agora/i })[0]);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/carrinho'));
  });

  it('single-fires: a double-tap while the reservation is in flight issues one reserve and one add', async () => {
    let resolveReserve!: (v: unknown) => void;
    reserve.mockImplementation(
      () => new Promise((r) => { resolveReserve = r; }),
    );
    render(<ProductDetailPage />);

    const btn = screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0];
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);

    expect(reserve).toHaveBeenCalledTimes(1);

    resolveReserve({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(1));
    expect(reserve).toHaveBeenCalledTimes(1);
  });
});

describe('ProductDetailPage unknown id', () => {
  it('renders a not-found state, not another product', () => {
    paramId = 'nope-does-not-exist';
    render(<ProductDetailPage />);

    expect(screen.getByText('Produto não encontrado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ver todos os produtos/i })).toHaveAttribute('href', '/produtos');
    expect(screen.queryByRole('button', { name: /adicionar ao carrinho/i })).not.toBeInTheDocument();
  });
});
