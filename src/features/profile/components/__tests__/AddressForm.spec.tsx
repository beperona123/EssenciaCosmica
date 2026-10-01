import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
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
