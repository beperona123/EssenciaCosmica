import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lookupCepAction } from '@/actions/addressActions';
import { AddressForm } from '../AddressForm';
import type { AddressData } from '../../schemas/profile.schema';

const SAVED: AddressData = {
  id: 'addr-1',
  zipCode: '01310-100',
  street: 'Avenida Paulista',
  number: '1000',
  complement: '',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  isMain: true,
};

describe('AddressForm — always in the edit state', () => {
  it.each(['add', 'edit'] as const)('renders editable fields with no per-field pencils (%s)', (viewState) => {
    render(
      <AddressForm
        viewState={viewState}
        initialData={viewState === 'edit' ? SAVED : undefined}
        onSubmit={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText('Editar campo')).not.toBeInTheDocument();
    for (const label of ['CEP', 'Rua / Avenida / Travessa', 'Número', 'Bairro', 'Cidade', 'Estado']) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute('readonly');
      expect(screen.getByLabelText(label)).not.toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('Cancelar with no changes calls onCancel straight away', () => {
    const onCancel = jest.fn();
    render(<AddressForm viewState="edit" initialData={SAVED} onSubmit={jest.fn()} onCancel={onCancel} />);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('Cancelar after a change asks first, and only Descartar calls onCancel', () => {
    const onCancel = jest.fn();
    render(<AddressForm viewState="edit" initialData={SAVED} onSubmit={jest.fn()} onCancel={onCancel} />);

    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '1001' } });
    expect(screen.getByText('alterado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('without onCancel, no Cancelar button is offered', () => {
    render(<AddressForm viewState="add" onSubmit={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });
});

describe('AddressForm — CEP autofill and the UF selector (address-cep-autofill)', () => {
  const lookup = lookupCepAction as jest.Mock;
  beforeEach(() => lookup.mockReset());

  it('offers the UF as a selector of the 27 federative units', () => {
    lookup.mockResolvedValue({ status: 'unavailable' });
    render(<AddressForm viewState="add" onSubmit={jest.fn()} onCancel={jest.fn()} />);
    expect(within(screen.getByRole('combobox', { name: 'Estado' })).getAllByRole('option')).toHaveLength(28);
  });

  it('typing a CEP suggests the address and city and UF stay editable', async () => {
    lookup.mockResolvedValue({
      status: 'found',
      address: { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' },
    });
    const user = userEvent.setup();
    render(<AddressForm viewState="add" onSubmit={jest.fn()} onCancel={jest.fn()} />);

    await user.type(screen.getByLabelText('CEP'), '01310100');

    await waitFor(() => expect(screen.getByLabelText('Cidade')).toHaveValue('São Paulo'));
    expect(screen.getByLabelText('Rua / Avenida / Travessa')).toHaveValue('Avenida Paulista');
    expect(screen.getByLabelText('Número')).toHaveFocus();
    // `address-cep-suggest-not-lock`: a suggestion, never a lock.
    expect(screen.getByLabelText('Estado').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Estado')).toHaveValue('SP');
    for (const label of ['Cidade', 'Estado']) {
      const field = screen.getByLabelText(label);
      expect(field).not.toHaveAttribute('readonly');
      expect(field).not.toHaveAccessibleDescription(/preenchido pelo CEP/i);
      expect(field.parentElement?.querySelector('[data-locked-icon]')).toBeNull();
    }
    await user.clear(screen.getByLabelText('Cidade'));
    await user.type(screen.getByLabelText('Cidade'), 'Osasco');
    expect(screen.getByLabelText('Cidade')).toHaveValue('Osasco');
    await user.selectOptions(screen.getByLabelText('Estado'), 'RJ');
    expect(screen.getByLabelText('Estado')).toHaveValue('RJ');
  });

  it('a CEP that does not exist blocks saving', async () => {
    lookup.mockResolvedValue({ status: 'not_found' });
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(
      <AddressForm
        viewState="edit"
        initialData={{ ...SAVED, zipCode: '' }}
        onSubmit={onSubmit}
        onCancel={jest.fn()}
      />,
    );

    await user.type(screen.getByLabelText('CEP'), '99999999');
    await waitFor(() => expect(screen.getByText('CEP não encontrado. Confira os números.')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Salvar endereço' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
