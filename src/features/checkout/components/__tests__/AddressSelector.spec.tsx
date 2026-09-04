import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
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
});
