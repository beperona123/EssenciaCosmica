import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { OrdersSection } from '../components/OrdersSection';
import { OrderData } from '../schemas/orders.schema';

const mockOrders: OrderData[] = [
  {
    id: '#999',
    status: 'AWAITING_PAYMENT',
    date: '2023-10-01',
    products: [],
    address: null,
    subtotal: 100,
    shippingValue: 10,
    promotions: [],
    total: 110,
  }
];

describe('OrdersSection', () => {
  it('renders a list of orders', () => {
    render(<OrdersSection orders={mockOrders} />);

    // Asserting that it displays the ID
    expect(screen.getByText('Pedido #999')).toBeInTheDocument();
  });

  it('colours the status label semantically (awaiting = amber, delivered = green)', () => {
    const { rerender } = render(<OrdersSection orders={mockOrders} />);
    expect(screen.getByText('Aguardando Pagamento').className).toMatch(/amber/);
    expect(screen.getByText('Aguardando Pagamento').className).toMatch(/amber/);

    rerender(<OrdersSection orders={[{ ...mockOrders[0], status: 'DELIVERED' }]} />);
    expect(screen.getByText('Entregue').className).toMatch(/green/);
  });

  it('formats the order date as DD/MM/YYYY', () => {
    render(<OrdersSection orders={mockOrders} />);
    expect(screen.getByText(/Data do pedido: 01\/10\/2023/)).toBeInTheDocument();
  });

  it('builds the support link from the configured WhatsApp number', () => {
    const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
    render(<OrdersSection orders={mockOrders} />);
    fireEvent.click(screen.getByRole('button', { name: /algum problema com o pedido/i }));
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://wa.me/5511999999999?text='),
      '_blank',
    );
    openSpy.mockRestore();
  });

  it('opens each order at its own URL (profile "Each profile section has its own URL")', () => {
    render(<OrdersSection orders={[{ ...mockOrders[0], id: 'order-abc' }]} />);
    expect(screen.getByRole('link', { name: /detalhes/i })).toHaveAttribute('href', '/perfil/pedidos/order-abc');
  });
});
