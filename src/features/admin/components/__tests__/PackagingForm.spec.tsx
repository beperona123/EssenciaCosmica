import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PackagingForm } from '../PackagingForm';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

describe('PackagingForm', () => {
  it('renders "Peso máximo (caixa + itens)" and does not render "Ordem de exibição"', () => {
    render(<PackagingForm onSubmit={jest.fn()} />);
    expect(screen.getByLabelText(/Peso máximo \(caixa \+ itens\)/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Ordem de exibição/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ordem de exibição/i)).not.toBeInTheDocument();
  });

  it('filters out non-digits in digit-only numeric fields', () => {
    render(<PackagingForm onSubmit={jest.fn()} />);
    const height = screen.getByLabelText(/Altura \*/i);
    fireEvent.change(height, { target: { value: '12 a b 3' } });
    expect(height).toHaveValue('123');

    const maxWeight = screen.getByLabelText(/Peso máximo \(caixa \+ itens\)/i);
    fireEvent.change(maxWeight, { target: { value: '5000 abc' } });
    expect(maxWeight).toHaveValue('5000');

    const emptyWeight = screen.getByLabelText(/Peso da embalagem vazia/i);
    fireEvent.change(emptyWeight, { target: { value: '150 xyz' } });
    expect(emptyWeight).toHaveValue('150');
  });

  it('renders unit suffixes mm and g', () => {
    render(<PackagingForm onSubmit={jest.fn()} />);
    expect(screen.getAllByText('mm', { selector: 'span' }).length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('g', { selector: 'span' }).length).toBeGreaterThanOrEqual(2);
  });

  it('submits valid data with default sortOrder 0', async () => {
    const onSubmit = jest.fn();
    render(<PackagingForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: 'Caixa P' } });
    fireEvent.change(screen.getByLabelText(/Altura \*/i), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/Largura \*/i), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Comprimento \*/i), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText(/Peso máximo \(caixa \+ itens\)/i), { target: { value: '2000' } });
    fireEvent.change(screen.getByLabelText(/Peso da embalagem vazia/i), { target: { value: '100' } });

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        name: 'Caixa P',
        innerHeightMm: 100,
        innerWidthMm: 150,
        innerLengthMm: 200,
        maxWeightGrams: 2000,
        emptyWeightGrams: 100,
        sortOrder: 0,
      }),
    );
  });
});
