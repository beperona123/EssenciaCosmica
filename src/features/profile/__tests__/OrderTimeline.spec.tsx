import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { OrderTimeline } from '../components/OrderTimeline';

describe('OrderTimeline', () => {
  it('renders cancelled status correctly', () => {
    render(<OrderTimeline status="Cancelado" dateStr="2023-10-01" />);
    
    expect(screen.getByText('Cancelado')).toBeInTheDocument();
    // Assuming we test for the red color class or specific text
    // We will expect this to fail right now
    expect(screen.getByTestId('timeline-cancel')).toBeInTheDocument();
  });

  it('renders other statuses correctly', () => {
    render(<OrderTimeline status="Pedido Enviado" />);
    
    expect(screen.getByText('Pedido Enviado')).toBeInTheDocument();
  });
});
