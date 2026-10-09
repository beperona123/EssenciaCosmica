import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AddressesSection } from '../AddressesSection';
import type { AddressData } from '../../schemas/profile.schema';
import { getUserAddressesAction, deleteAddressAction } from '@/actions/addressActions';

const ADDRESSES: AddressData[] = [
  {
    id: 'addr-main',
    zipCode: '01000-000',
    street: 'Rua Principal',
    number: '1',
    complement: '',
    neighborhood: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  },
  {
    id: 'addr-second',
    zipCode: '02000-000',
    street: 'Rua Secundária',
    number: '2',
    complement: '',
    neighborhood: 'Bairro',
    city: 'São Paulo',
    state: 'SP',
    isMain: false,
  },
];

describe('AddressesSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getUserAddressesAction as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 'srv-42',
          cep: '02000-000',
          street: 'Rua Secundária',
          number: '2',
          complement: null,
          district: 'Bairro',
          city: 'São Paulo',
          state: 'SP',
          isMain: false,
        },
      ],
    });
    (deleteAddressAction as jest.Mock).mockResolvedValue({ success: true });
  });

  it('loads real addresses and deletes by the real backend id', async () => {
    const user = userEvent.setup();
    render(<AddressesSection />);

    await waitFor(() => expect(screen.getByText('Rua Secundária, 2')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Deletar endereço' }));
    await user.click(screen.getByRole('button', { name: 'Deletar' }));

    expect(deleteAddressAction as jest.Mock).toHaveBeenCalledWith('srv-42');
  });

  it('frames the delete confirmation as irreversible', async () => {
    const user = userEvent.setup();
    render(<AddressesSection initialAddresses={ADDRESSES} />);

    // The non-main address exposes a delete button (AddressCard).
    await user.click(screen.getByRole('button', { name: 'Deletar endereço' }));

    expect(screen.getByText('Deletar endereço?')).toBeInTheDocument();
    expect(screen.getByText('Esta ação não pode ser desfeita.')).toBeInTheDocument();
    // The confirm button carries the destructive treatment.
    expect(screen.getByRole('button', { name: 'Deletar' }).className).toMatch(/bg-error/);
  });

  it('editing an address shows the editing heading, and Cancelar returns to the list', async () => {
    const user = userEvent.setup();
    render(<AddressesSection initialAddresses={ADDRESSES} />);

    await user.click(screen.getAllByRole('button', { name: /editar endereço/i })[0]);
    expect(screen.getByRole('heading', { name: 'Editando endereço' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('heading', { name: 'Endereços' })).toBeInTheDocument();
  });
});
