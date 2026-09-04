import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PromotionForm } from '../PromotionForm';

const products = [{ id: 'prod-1', name: 'Óleo Essencial' }];

describe('PromotionForm — usage limits, stacking, minimum quantity', () => {
  it('renders the four new controls and submits their values', async () => {
    const onSubmit = jest.fn();
    render(<PromotionForm products={products} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Compre 3, 15% off' } });
    fireEvent.change(screen.getByLabelText('Código *'), { target: { value: 'BUY3' } });
    fireEvent.change(screen.getByLabelText(/Valor \*/), { target: { value: '15' } });

    // The four fields this change adds to the form.
    fireEvent.change(screen.getByLabelText('Quantidade mínima'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Limite total de usos'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Limite por cliente'), { target: { value: '1' } });
    fireEvent.click(screen.getByLabelText('Não (exclusiva)'));

    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      minimumQuantity: '3',
      usageLimit: '500',
      usageLimitPerUser: '1',
      stackable: false,
    });
  });

  it('pre-fills the new fields from initialData and defaults stackable to true', () => {
    render(
      <PromotionForm
        products={products}
        onSubmit={jest.fn()}
        initialData={{
          name: 'Existente',
          isAutomatic: true,
          usageLimitPerUser: '2',
          usageLimit: '10',
          minimumQuantity: '4',
          stackable: false,
        }}
      />,
    );

    expect(screen.getByLabelText('Limite por cliente')).toHaveValue(2);
    expect(screen.getByLabelText('Limite total de usos')).toHaveValue(10);
    expect(screen.getByLabelText('Quantidade mínima')).toHaveValue(4);
    expect(screen.getByLabelText('Não (exclusiva)')).toBeChecked();
  });
});
