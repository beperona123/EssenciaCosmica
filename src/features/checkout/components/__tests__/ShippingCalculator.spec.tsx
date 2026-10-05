import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShippingCalculator } from '../ShippingCalculator';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/store/useCartStore');
jest.mock('@/reusable/ui/form-inputs/CepInput', () => ({
  CepInput: (props: { value: string; onAccept: (v: string) => void }) => (
    <input aria-label="CEP" value={props.value} onChange={(e) => props.onAccept(e.target.value)} />
  ),
}));

function quoteWith(option: Record<string, unknown>) {
  (axios.post as jest.Mock).mockResolvedValue({ data: { data: { options: [option] } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  (useCartStore as unknown as jest.Mock).mockReturnValue({
    items: [{ productId: 'p1', name: 'Óleo', category: 'c', image: '/i.jpg', price: 100, quantity: 1 }],
    checkoutCep: null,
    setCheckoutCep: jest.fn(),
    setCheckoutShippingCost: jest.fn(),
  });
});

async function calculate(cep = '01310100') {
  fireEvent.change(screen.getByLabelText('CEP'), { target: { value: cep } });
  fireEvent.click(screen.getByRole('button', { name: 'Calcular' }));
}

describe('ShippingCalculator — signed-out freight preview', () => {
  it('names the CEP it priced and says the final value depends on the delivery address', async () => {
    quoteWith({ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.4, deliveryDays: null, deliveryRangeMin: 5, deliveryRangeMax: 8, estimated: false });
    render(<ShippingCalculator />);

    await calculate();

    await waitFor(() => expect(screen.getByText('Para o CEP 01310-100')).toBeInTheDocument());
    expect(screen.getByText('R$ 23,40')).toBeInTheDocument();
    expect(screen.getByText(/Correios PAC, chega em 5 a 8 dias úteis\./)).toBeInTheDocument();
    expect(screen.getByText(/O valor final é calculado para o seu endereço de entrega\./)).toBeInTheDocument();
  });

  it('never calls the per-state fallback an estimate', async () => {
    quoteWith({ serviceId: 0, name: 'Entrega padrão', carrier: null, price: 25, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true });
    render(<ShippingCalculator />);

    await calculate();

    await waitFor(() => expect(screen.getByText('R$ 25,00')).toBeInTheDocument());
    expect(screen.queryByText(/estimad/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pode mudar/i)).not.toBeInTheDocument();
  });

  it('shows zero freight as "Grátis"', async () => {
    quoteWith({ serviceId: 0, name: 'Entrega padrão', carrier: null, price: 0, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true });
    render(<ShippingCalculator />);

    await calculate();

    await waitFor(() => expect(screen.getByText('Grátis')).toBeInTheDocument());
  });

  it('uses a transparent bordered section', () => {
    const { container } = render(<ShippingCalculator />);
    expect(container.firstElementChild).toHaveClass('bg-transparent');
  });
});
