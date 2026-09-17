import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import { OrdersSection } from '../components/OrdersSection';
import { OrderData } from '../schemas/orders.schema';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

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

  describe('"ver pedido" (REPLACED order) navigation', () => {
    const replacedOrder: OrderData = {
      ...mockOrders[0],
      id: '#111',
      status: 'REPLACED',
      replacedByOrderId: 'order-not-on-this-page',
    };

    beforeEach(() => {
      mockedAxios.get.mockReset();
    });

    it('fetches and shows the replacement order when it is not on the current page', async () => {
      mockedAxios.get.mockResolvedValue({
        data: {
          data: {
            id: 'order-not-on-this-page',
            status: 'PAYMENT_APPROVED',
            subtotal: 50,
            shipping: 10,
            total: 60,
            createdAt: '2023-11-01T00:00:00Z',
            orderItems: [],
            promotions: [],
          },
        },
      });

      render(<OrdersSection orders={[replacedOrder]} />);
      fireEvent.click(screen.getByRole('button', { name: /detalhes/i }));

      fireEvent.click(screen.getByRole('button', { name: 'ver pedido #order-not-on-this-page' }));

      expect(mockedAxios.get).toHaveBeenCalledWith('/api/orders/order-not-on-this-page');
      await waitFor(() => expect(screen.getByText('Pedido order-not-on-this-page')).toBeInTheDocument());
    });

    it('switches to the replacement without a fetch when it is already on the current page', async () => {
      const replacementOnPage: OrderData = {
        ...mockOrders[0],
        id: 'order-already-here',
        status: 'PAYMENT_APPROVED',
      };
      const replacedWithLocalTarget: OrderData = { ...replacedOrder, replacedByOrderId: 'order-already-here' };

      render(<OrdersSection orders={[replacedWithLocalTarget, replacementOnPage]} />);
      fireEvent.click(screen.getAllByRole('button', { name: /detalhes/i })[0]);

      fireEvent.click(screen.getByRole('button', { name: 'ver pedido #order-already-here' }));

      expect(screen.getByText('Pedido order-already-here')).toBeInTheDocument();
      expect(mockedAxios.get).not.toHaveBeenCalled();
    });
  });
});
