import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { OrdersSection } from '../components/OrdersSection';
import { OrderData } from '../schemas/orders.schema';

const mockOrders: OrderData[] = [
  {
    id: '#999',
    status: 'Aguardando Pagamento',
    date: '2023-10-01',
    products: [],
    address: {},
    subtotal: 100,
    shippingValue: 10,
    promotionDiscount: 0,
    couponDiscount: 0,
    total: 110,
  }
];

describe('OrdersSection', () => {
  it('renders a list of orders', () => {
    render(<OrdersSection orders={mockOrders} />);
    
    // Asserting that it displays the ID
    expect(screen.getByText('Pedido #999')).toBeInTheDocument();
  });
});
