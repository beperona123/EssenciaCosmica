import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BatchForm } from '../BatchForm';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

const PRODUCTS = [{ id: '11111111-1111-1111-1111-111111111111', name: 'Óleo da Estrela' }];

describe('BatchForm — launchDate enabled only for pre-sale (AD30)', () => {
  it('disables launchDate input by default when status is DRAFT', () => {
    render(<BatchForm products={PRODUCTS} onSubmit={jest.fn()} />);
    const launchDateInput = screen.getByLabelText(/Data de Lançamento/i);
    expect(launchDateInput).toBeDisabled();
  });

  it('disables launchDate input when status is ACTIVE or SOLD_OUT', () => {
    const { rerender } = render(
      <BatchForm products={PRODUCTS} onSubmit={jest.fn()} initialData={{ status: 'ACTIVE' }} />,
    );
    expect(screen.getByLabelText(/Data de Lançamento/i)).toBeDisabled();

    rerender(
      <BatchForm products={PRODUCTS} onSubmit={jest.fn()} initialData={{ status: 'SOLD_OUT' }} />,
    );
    expect(screen.getByLabelText(/Data de Lançamento/i)).toBeDisabled();
  });

  it('enables launchDate input when status is PRE_SALE', () => {
    render(
      <BatchForm products={PRODUCTS} onSubmit={jest.fn()} initialData={{ status: 'PRE_SALE' }} />,
    );
    const launchDateInput = screen.getByLabelText(/Data de Lançamento/i);
    expect(launchDateInput).toBeEnabled();
  });
});

describe('BatchForm — launchDate São Paulo timezone round-trip (fix-batch-launch-date-timezone)', () => {
  const VALID_PRODUCTS = [{ id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', name: 'Óleo da Estrela' }];

  it('shows the stored UTC instant in America/Sao_Paulo local time and submits the same instant when untouched', async () => {
    const onSubmit = jest.fn();
    render(
      <BatchForm
        products={VALID_PRODUCTS}
        onSubmit={onSubmit}
        initialData={{
          productId: VALID_PRODUCTS[0].id,
          totalQuantity: 10,
          availableQuantity: 10,
          regularPrice: 99.9,
          preSalePrice: '79.90',
          launchDate: '2026-12-01T15:00:00.000Z',
          status: 'PRE_SALE',
        }}
      />,
    );

    const launchDateInput = screen.getByLabelText(/Data de Lançamento/i) as HTMLInputElement;
    expect(launchDateInput.value).toBe('2026-12-01T12:00');

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].launchDate).toBe('2026-12-01T15:00:00.000Z');
  });

  it('converts a newly entered São Paulo local launchDate back to the UTC instant on submit', async () => {
    const onSubmit = jest.fn();
    render(
      <BatchForm
        products={VALID_PRODUCTS}
        onSubmit={onSubmit}
        initialData={{
          productId: VALID_PRODUCTS[0].id,
          totalQuantity: 10,
          availableQuantity: 10,
          regularPrice: 99.9,
          preSalePrice: '79.90',
          launchDate: '2026-12-01T03:00:00.000Z',
          status: 'PRE_SALE',
        }}
      />,
    );

    const launchDateInput = screen.getByLabelText(/Data de Lançamento/i) as HTMLInputElement;
    expect(launchDateInput.value).toBe('2026-12-01T00:00');

    fireEvent.change(launchDateInput, { target: { value: '2026-12-01T18:30' } });
    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].launchDate).toBe('2026-12-01T21:30:00.000Z');
  });
});
