import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { OrderSummary } from '../OrderSummary';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/store/useCartStore');

describe('OrderSummary', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      items: [{ productId: '1', price: 100, quantity: 2 }],
    });
  });

  it('renders correctly with subtotal', () => {
    render(<OrderSummary onFinish={() => {}} isAuthenticated={false} />);
    expect(screen.getByText('Resumo do Pedido')).toBeInTheDocument();
    expect(screen.getByText(/R\$\s*200,00/)).toBeInTheDocument();
  });

  it('renders unauthenticated state CTA', () => {
    render(<OrderSummary onFinish={() => {}} isAuthenticated={false} />);
    expect(screen.getByText(/Você precisa ter uma conta para realizar seu pedido/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Crie sua conta aqui/i })).toBeInTheDocument();
  });

  it('renders authenticated state CTA', () => {
    render(<OrderSummary onFinish={() => {}} isAuthenticated={true} />);
    expect(screen.getByRole('button', { name: /Finalizar Compra/i })).toBeInTheDocument();
    expect(screen.queryByText(/Você precisa ter uma conta/i)).not.toBeInTheDocument();
  });
});
