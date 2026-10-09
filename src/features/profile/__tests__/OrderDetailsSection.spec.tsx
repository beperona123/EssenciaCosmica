import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { OrderDetailsSection } from '../components/OrderDetailsSection';
import { OrderData } from '../schemas/orders.schema';

const baseOrder: OrderData = {
  id: '#999',
  status: 'DELIVERED',
  date: '2023-10-01',
  products: [
    { productId: 'p1', name: 'Óleo Essencial', category: 'Óleo', quantity: 2, unitPrice: 50 },
  ],
  address: null,
  subtotal: 100,
  shippingValue: 10,
  promotions: [],
  total: 110,
};

describe('OrderDetailsSection', () => {
  it('lists each applied promotion by name with its own amount, no aggregate figure', () => {
    render(
      <OrderDetailsSection
        order={{
          ...baseOrder,
          promotions: [
            { id: 'op-1', code: 'BEMVINDO10', name: 'Boas-vindas', appliedAmount: 10 },
            { id: 'op-2', code: null, name: 'Frete fixo', appliedAmount: 5 },
          ],
          total: 95,
        }}
      />,
    );

    expect(screen.getByText('Cupom Boas-vindas')).toBeInTheDocument();
    expect(screen.getByText('- R$ 10,00')).toBeInTheDocument();
    expect(screen.getByText('Desconto Frete fixo')).toBeInTheDocument();
    expect(screen.getByText('- R$ 5,00')).toBeInTheDocument();
    expect(screen.getByText('R$ 95,00')).toBeInTheDocument();
  });

  it('shows no discount lines for an order with no promotions', () => {
    render(<OrderDetailsSection order={baseOrder} />);
    expect(screen.queryByText(/Cupom|Desconto/)).not.toBeInTheDocument();
  });

  it('omits the address block when the order has none', () => {
    render(<OrderDetailsSection order={baseOrder} />);
    expect(screen.queryByText('Endereço de Entrega')).not.toBeInTheDocument();
  });

  it('shows the tracking code and a link to the carrier page once the shipment has a tracking code', () => {
    render(
      <OrderDetailsSection
        order={{ ...baseOrder, status: 'SHIPPED', shippingCode: 'SF123456789BR', trackingUrl: 'https://superfrete.com/rastreio/SF123456789BR' }}
      />,
    );

    expect(screen.getByText('SF123456789BR')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Rastrear pedido' });
    expect(link).toHaveAttribute('href', 'https://superfrete.com/rastreio/SF123456789BR');
  });

  it('shows no tracking code before dispatch (shipment still DRAFT, no tracking code yet)', () => {
    render(<OrderDetailsSection order={{ ...baseOrder, status: 'AWAITING_PAYMENT' }} />);
    expect(screen.queryByText(/Rastreamento/)).not.toBeInTheDocument();
  });

  it('shows a working "ver pedido" link for a replaced order', () => {
    const onViewReplacement = jest.fn();
    render(
      <OrderDetailsSection
        order={{ ...baseOrder, status: 'REPLACED', replacedByOrderId: 'order-new-1' }}
        onViewReplacement={onViewReplacement}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ver pedido #order-new-1' }));
    expect(onViewReplacement).toHaveBeenCalledTimes(1);
  });
  it('links back to the orders list it belongs to', () => {
    render(<OrderDetailsSection order={baseOrder} />);
    expect(screen.getByRole('link', { name: 'Voltar para meus pedidos' })).toHaveAttribute('href', '/perfil/pedidos');
  });

  it('says "Pago via PIX" only once the order is paid', () => {
    const { rerender } = render(<OrderDetailsSection order={{ ...baseOrder, status: 'AWAITING_PAYMENT' }} />);
    expect(screen.queryByText('Pago via PIX')).not.toBeInTheDocument();
    rerender(<OrderDetailsSection order={{ ...baseOrder, status: 'PAYMENT_APPROVED' }} />);
    expect(screen.getByText('Pago via PIX')).toBeInTheDocument();
  });
});
