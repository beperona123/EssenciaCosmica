import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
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
  it('renders the order id as an h2 heading', () => {
    render(<OrderDetailsSection order={baseOrder} />);
    expect(screen.getByRole('heading', { level: 2, name: `Pedido ${baseOrder.id}` })).toBeInTheDocument();
  });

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

  describe('items on a phone (fix-order-items-table-mobile)', () => {
    const twoItems: OrderData = {
      ...baseOrder,
      products: [
        { productId: 'p1', name: 'Óleo Essencial', category: 'Óleo', quantity: 2, unitPrice: 50 },
        { productId: 'p2', name: 'Óleo Cósmico', category: 'Óleo', quantity: 3, unitPrice: 8 },
      ],
    };

    it('lists every item as a stacked row with name, unit price, quantity and subtotal', () => {
      render(<OrderDetailsSection order={twoItems} />);
      const list = screen.getByRole('list', { name: 'Itens do pedido' });
      const rows = within(list).getAllByRole('listitem');
      expect(rows).toHaveLength(2);
      expect(within(rows[0]).getByText('Óleo Essencial')).toBeInTheDocument();
      expect(within(rows[0]).getByText('R$ 50,00')).toBeInTheDocument();
      expect(within(rows[0]).getByText('2x')).toBeInTheDocument();
      expect(within(rows[0]).getByText('R$ 100,00')).toBeInTheDocument();
      expect(within(rows[1]).getByText('Óleo Cósmico')).toBeInTheDocument();
      expect(within(rows[1]).getByText('R$ 8,00')).toBeInTheDocument();
      expect(within(rows[1]).getByText('3x')).toBeInTheDocument();
      expect(within(rows[1]).getByText('R$ 24,00')).toBeInTheDocument();
    });

    it('shows the stacked list only below md and the table only from md up, with no forced min width', () => {
      render(<OrderDetailsSection order={twoItems} />);
      const list = screen.getByRole('list', { name: 'Itens do pedido' });
      expect(list.className).toContain('md:hidden');
      const table = screen.getByRole('table');
      expect(table.className).not.toContain('min-w-');
      const wrapper = table.closest('.hidden');
      expect(wrapper).not.toBeNull();
      expect(wrapper?.className).toContain('md:block');
    });
  });

  describe('nota fiscal', () => {
    const PENDING_NFE_NOTICE = 'A nota fiscal será enviada por e-mail assim que for emitida.';
    const DANFE = 'https://files.example.com/nfe/danfe.pdf';

    it.each(['PAYMENT_APPROVED', 'SEPARATING'] as const)(
      'a paid order not yet shipped (%s) with an authorized NF-e links to its DANFE and hides the pending notice',
      (status) => {
        render(<OrderDetailsSection order={{ ...baseOrder, status, danfeUrl: DANFE }} />);
        expect(screen.getByRole('link', { name: 'Ver nota fiscal' })).toHaveAttribute('href', DANFE);
        expect(screen.queryByText(PENDING_NFE_NOTICE)).not.toBeInTheDocument();
        expect(screen.queryByText('A nota fiscal será enviada junto com o envio do pedido.')).not.toBeInTheDocument();
      },
    );

    it.each(['PAYMENT_APPROVED', 'SEPARATING'] as const)(
      'a paid order not yet shipped (%s) without an authorized NF-e says the nota fiscal will arrive by e-mail once issued',
      (status) => {
        render(<OrderDetailsSection order={{ ...baseOrder, status, danfeUrl: null }} />);
        expect(screen.getByText(PENDING_NFE_NOTICE)).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Ver nota fiscal' })).not.toBeInTheDocument();
      },
    );

    it.each(['SHIPPED', 'DELIVERED'] as const)('a %s order links to its DANFE', (status) => {
      render(<OrderDetailsSection order={{ ...baseOrder, status, danfeUrl: DANFE }} />);
      expect(screen.getByRole('link', { name: 'Ver nota fiscal' })).toHaveAttribute('href', DANFE);
      expect(screen.queryByText(PENDING_NFE_NOTICE)).not.toBeInTheDocument();
    });

    it('a shipped order without an authorized nota fiscal shows neither the note nor a link', () => {
      render(<OrderDetailsSection order={{ ...baseOrder, status: 'SHIPPED', danfeUrl: null }} />);
      expect(screen.queryByText(PENDING_NFE_NOTICE)).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Ver nota fiscal' })).not.toBeInTheDocument();
    });

    it('an unpaid order mentions no nota fiscal', () => {
      render(<OrderDetailsSection order={{ ...baseOrder, status: 'AWAITING_PAYMENT' }} />);
      expect(screen.queryByText(PENDING_NFE_NOTICE)).not.toBeInTheDocument();
    });
  });
});
