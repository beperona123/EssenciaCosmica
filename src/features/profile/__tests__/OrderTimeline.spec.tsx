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
