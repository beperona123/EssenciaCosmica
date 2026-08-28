import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { OrderTimeline } from '../components/OrderTimeline';

describe('OrderTimeline', () => {
  it('renders cancelled status correctly', () => {
    render(<OrderTimeline status="Cancelado" timelineDates={{ 'Cancelado': '2023-10-01' }} />);
    
    expect(screen.getByText('Cancelado')).toBeInTheDocument();
    expect(screen.getByText('2023-10-01')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-cancel')).toBeInTheDocument();
  });

  it('renders other statuses correctly', () => {
    render(<OrderTimeline status="Pedido Enviado" />);
    
    expect(screen.getByText('Pedido Enviado')).toBeInTheDocument();
  });
});
