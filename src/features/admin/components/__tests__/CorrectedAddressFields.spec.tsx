import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lookupCepAction } from '@/actions/addressActions';
import {
  CorrectedAddressFields,
  EMPTY_CORRECTED_ADDRESS,
  type CorrectedAddressForm,
} from '../CorrectedAddressFields';

function Harness() {
  const [value, setValue] = useState<CorrectedAddressForm>(EMPTY_CORRECTED_ADDRESS);
  return (
    <>
      <CorrectedAddressFields value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}

const current = () => JSON.parse(screen.getByTestId('value').textContent || '{}') as CorrectedAddressForm;

describe('CorrectedAddressFields (admin order re-creation, address-cep-autofill)', () => {
  const lookup = lookupCepAction as jest.Mock;
  beforeEach(() => lookup.mockReset());

  it('labels every field and offers the UF only from the 27', () => {
    render(<Harness />);
    for (const label of ['CEP', 'Rua', 'Número', 'Complemento (opcional)', 'Bairro', 'Cidade', 'UF']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    const uf = screen.getByRole('combobox', { name: 'UF' });
    expect(within(uf).getAllByRole('option')).toHaveLength(28);

    fireEvent.change(uf, { target: { value: 'MG' } });
    expect(current().state).toBe('MG');
  });

  it('stacks the fields in one column on a phone, the street spanning both columns from sm', () => {
    render(<Harness />);

    const grid = screen.getByLabelText('CEP').parentElement?.parentElement;
    expect(grid).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    expect(grid).not.toHaveClass('grid-cols-2');
    expect(screen.getByLabelText('Rua').parentElement).toHaveClass('sm:col-span-2');
    expect(screen.getByLabelText('Rua').parentElement).not.toHaveClass('col-span-2');
  });

  it('a found CEP fills street, district, city and UF', async () => {
    lookup.mockResolvedValue({
      status: 'found',
      address: { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' },
    });
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('CEP'), '01310100');

    await waitFor(() => expect(current().city).toBe('São Paulo'));
    expect(current()).toMatchObject({ street: 'Avenida Paulista', district: 'Bela Vista', state: 'SP' });
    expect(lookup).toHaveBeenCalledWith('01310-100');
  });

  it('a whole-city CEP keeps the street and district the admin typed', async () => {
    lookup.mockResolvedValue({
      status: 'found',
      address: { cep: '78175000', street: '', neighborhood: '', city: 'Poconé', state: 'MT' },
    });
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('Rua'), 'Rua das Flores');
    await user.type(screen.getByLabelText('Bairro'), 'Centro');
    await user.type(screen.getByLabelText('CEP'), '78175000');

    await waitFor(() => expect(current().city).toBe('Poconé'));
    expect(current()).toMatchObject({ street: 'Rua das Flores', district: 'Centro', state: 'MT' });
  });

  it('a CEP that does not exist is flagged', async () => {
    lookup.mockResolvedValue({ status: 'not_found' });
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('CEP'), '99999999');

    await waitFor(() => expect(screen.getByText('CEP não encontrado. Confira os números.')).toBeInTheDocument());
  });
});
