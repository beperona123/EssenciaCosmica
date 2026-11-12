import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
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
