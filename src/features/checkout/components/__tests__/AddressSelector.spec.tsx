import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AddressSelector } from '../AddressSelector';
import { useCartStore } from '@/store/useCartStore';
import { getUserAddressesAction } from '@/actions/addressActions';

jest.mock('@/store/useCartStore');

const mockGetAddresses = getUserAddressesAction as jest.Mock;
const setSelectedAddressId = jest.fn();
const setCheckoutShippingCost = jest.fn();

const ADDRESS_ROW = {
  id: 'addr-1',
  cep: '01000-000',
  street: 'Rua Real',
  number: '10',
  complement: null,
  district: 'Centro',
  city: 'São Paulo',
  state: 'SP',
  isMain: true,
};

describe('AddressSelector', () => {
  beforeEach(() => {
    (useCartStore as unknown as jest.Mock).mockReturnValue({
      setSelectedAddressId,
      setCheckoutShippingCost,
    });
    setSelectedAddressId.mockClear();
    setCheckoutShippingCost.mockClear();
  });

  it('lists a real address and writes its id to the cart store', async () => {
    mockGetAddresses.mockResolvedValueOnce({ data: [ADDRESS_ROW] });

    render(<AddressSelector />);

    await waitFor(() => expect(screen.getByText(/Rua Real, 10/)).toBeInTheDocument());
    expect(setSelectedAddressId).toHaveBeenCalledWith('addr-1');
  });

  it('prompts to add an address when the buyer has none yet', async () => {
    mockGetAddresses.mockResolvedValueOnce({ data: [] });

    render(<AddressSelector />);

    await waitFor(() =>
      expect(screen.getByText('Você ainda não tem um endereço cadastrado.')).toBeInTheDocument(),
    );
    expect(setSelectedAddressId).toHaveBeenCalledWith(null);
  });

  it('shows an error state with retry (not the empty state) when the load fails', async () => {
    mockGetAddresses.mockResolvedValueOnce({ error: 'indisponível' });

    render(<AddressSelector />);

    await waitFor(() =>
      expect(screen.getByText('Não foi possível carregar seus endereços.')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    expect(screen.queryByText('Você ainda não tem um endereço cadastrado.')).not.toBeInTheDocument();

    // Retry re-issues the load.
    mockGetAddresses.mockResolvedValueOnce({ data: [ADDRESS_ROW] });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.getByText(/Rua Real, 10/)).toBeInTheDocument());
  });

  it('keeps its bordered sections transparent', async () => {
    mockGetAddresses.mockResolvedValueOnce({ data: [ADDRESS_ROW] });
    render(<AddressSelector />);
    const street = await screen.findByText(/Rua Real, 10/);
    expect(street.closest('div.border')).toHaveClass('bg-transparent');

    mockGetAddresses.mockResolvedValueOnce({ data: [] });
    const { container } = render(<AddressSelector />);
    await screen.findByText('Você ainda não tem um endereço cadastrado.');
    expect(container.querySelector('div.border')).toHaveClass('bg-transparent');
  });

  describe('the edit modal keeps unsaved changes (profile-field-edit-state)', () => {
    async function openEditWithAChange() {
      mockGetAddresses.mockResolvedValueOnce({ data: [ADDRESS_ROW] });
      render(<AddressSelector />);
      fireEvent.click(await screen.findByRole('button', { name: 'Editar endereço Rua Real, 10' }));
      const number = await screen.findByLabelText('Número');
      fireEvent.change(number, { target: { value: '99' } });
      return number;
    }

    it('Escape inside a changed field asks before discarding and keeps the modal open', async () => {
      const number = await openEditWithAChange();

      fireEvent.keyDown(number, { key: 'Escape' });

      expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
      expect(screen.getByLabelText('Número')).toHaveValue('99');
    });

    it('the ✕ with changes asks first; "Continuar editando" keeps them', async () => {
      await openEditWithAChange();

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));

      expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
      expect(screen.getByLabelText('Número')).toHaveValue('99');
    });

    it('the ✕ without changes closes straight away', async () => {
      mockGetAddresses.mockResolvedValueOnce({ data: [ADDRESS_ROW] });
      render(<AddressSelector />);
      fireEvent.click(await screen.findByRole('button', { name: 'Editar endereço Rua Real, 10' }));
      await screen.findByLabelText('Número');

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));

      await waitFor(() => expect(screen.queryByLabelText('Número')).not.toBeInTheDocument());
      expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    });
  });
});
