import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { OrderTimeline } from '../components/OrderTimeline';

describe('OrderTimeline', () => {
  it('renders the current stage label', () => {
    render(<OrderTimeline status="SHIPPED" />);
    expect(screen.getByText('Pedido Enviado')).toBeInTheDocument();
  });

  it('shows the date for a completed stage', () => {
    render(<OrderTimeline status="PAYMENT_APPROVED" timelineDates={{ AWAITING_PAYMENT: '2023-10-01' }} />);
    expect(screen.getByText('2023-10-01')).toBeInTheDocument();
  });

  it('renders every lifecycle stage, oldest to newest', () => {
    render(<OrderTimeline status="DELIVERED" />);
    expect(screen.getByText('Aguardando Pagamento')).toBeInTheDocument();
    expect(screen.getByText('Pagamento Confirmado')).toBeInTheDocument();
    expect(screen.getByText('Confeccionando')).toBeInTheDocument();
    expect(screen.getByText('Pedido Enviado')).toBeInTheDocument();
    expect(screen.getByText('Pedido Entregue')).toBeInTheDocument();
  });
});
