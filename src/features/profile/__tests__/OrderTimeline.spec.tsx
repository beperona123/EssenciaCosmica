import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { OrderTimeline } from '../components/OrderTimeline';

describe('OrderTimeline', () => {
  it('renders the current stage label', () => {
    render(<OrderTimeline status="SHIPPED" />);
    expect(screen.getByText('Enviado')).toBeInTheDocument();
  });

  it('shows the date for a completed stage', () => {
    render(<OrderTimeline status="PAYMENT_APPROVED" timelineDates={{ AWAITING_PAYMENT: '2023-10-01' }} />);
    expect(screen.getByText('2023-10-01')).toBeInTheDocument();
  });

  it('renders every lifecycle stage, oldest to newest', () => {
    render(<OrderTimeline status="DELIVERED" />);
    expect(screen.getByText('Aguardando Pagamento')).toBeInTheDocument();
    expect(screen.getByText('Pagamento Aprovado')).toBeInTheDocument();
    expect(screen.getByText('Separando Pedido')).toBeInTheDocument();
    expect(screen.getByText('Enviado')).toBeInTheDocument();
    expect(screen.getByText('Entregue')).toBeInTheDocument();
  });

  describe('responsive layout (storefront-mobile-layout-fixes, M-08)', () => {
    it('stacks the stages vertically below md and lays them out in a row from md', () => {
      render(<OrderTimeline status="SHIPPED" />);
      const root = screen.getByTestId('order-timeline');
      expect(root).toHaveClass('flex-col', 'md:flex-row');
    });

    it('only fixes a stage width from md, so five stages cannot overflow a phone', () => {
      render(<OrderTimeline status="SHIPPED" />);
      for (const label of ['Aguardando Pagamento', 'Pagamento Aprovado', 'Separando Pedido', 'Enviado', 'Entregue']) {
        const step = screen.getByText(label).closest('[data-testid="order-timeline-step"]');
        expect(step).not.toBeNull();
        expect(step).toHaveClass('md:w-28', 'md:shrink-0');
        expect(step).not.toHaveClass('w-28');
        expect(step).not.toHaveClass('shrink-0');
      }
    });

    it('draws the connector between stages vertically below md', () => {
      render(<OrderTimeline status="SHIPPED" />);
      const connectors = screen.getAllByTestId('order-timeline-connector');
      expect(connectors).toHaveLength(4);
      for (const connector of connectors) expect(connector).toHaveClass('w-1', 'md:h-1', 'md:flex-1');
    });

    it('fills the connectors up to the current stage', () => {
      render(<OrderTimeline status="SEPARATING" />);
      const fills = screen.getAllByTestId('order-timeline-connector').map((c) => (c.firstElementChild as HTMLElement).style.getPropertyValue('--fill'));
      expect(fills).toEqual(['100%', '100%', '50%', '0%']);
    });
  });

  it('renders a dedicated panel for cancelled orders', () => {
    render(<OrderTimeline status="CANCELLED" />);
    expect(screen.getByText('Pedido cancelado')).toBeInTheDocument();
  });

  it('renders a dedicated panel for replaced orders', () => {
    render(<OrderTimeline status="REPLACED" />);
    expect(screen.getByText('Pedido substituído')).toBeInTheDocument();
  });

  it('links to the replacement order when replacedByOrderId is set', () => {
    const onViewReplacement = jest.fn();
    render(
      <OrderTimeline status="REPLACED" replacedByOrderId="order-42" onViewReplacement={onViewReplacement} />,
    );
    const link = screen.getByRole('button', { name: 'ver pedido #order-42' });
    fireEvent.click(link);
    expect(onViewReplacement).toHaveBeenCalledTimes(1);
  });

  it('shows no replacement link when replacedByOrderId is absent', () => {
    render(<OrderTimeline status="REPLACED" />);
    expect(screen.queryByRole('button', { name: /ver pedido/i })).not.toBeInTheDocument();
  });
});
