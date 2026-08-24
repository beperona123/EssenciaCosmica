import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShippingCalculator } from '../ShippingCalculator';
import { calculateShipping } from '@/services/mocks/superFreteApi';

jest.mock('@/services/mocks/superFreteApi');

describe('ShippingCalculator', () => {
  it('renders correctly', () => {
    render(<ShippingCalculator />);
    expect(screen.getByText('Calcule seu frete')).toBeInTheDocument();
    expect(screen.getByLabelText(/cep/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /calcular/i })).toBeInTheDocument();
  });

  it('calculates shipping on button click', async () => {
    (calculateShipping as jest.Mock).mockResolvedValue({
      address: 'São Paulo, SP',
      price: 15.9,
      deliveryDays: 2,
    });

    render(<ShippingCalculator />);
    
    const input = screen.getByLabelText(/cep/i);
    const button = screen.getByRole('button', { name: /calcular/i });

    fireEvent.change(input, { target: { value: '01000000' } });
    fireEvent.click(button);

    expect(calculateShipping).toHaveBeenCalledWith('01000000');

    await waitFor(() => {
      expect(screen.getByText('São Paulo, SP')).toBeInTheDocument();
      expect(screen.getByText(/15,90/)).toBeInTheDocument();
      expect(screen.getByText(/Entrega em 2 dias úteis/i)).toBeInTheDocument();
    });
  });
});
