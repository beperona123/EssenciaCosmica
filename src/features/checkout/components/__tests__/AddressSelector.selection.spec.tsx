import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AddressSelector } from '../AddressSelector';
import { useCartStore } from '@/store/useCartStore';
import { getUserAddressesAction, createAddressAction } from '@/actions/addressActions';
import type { AddressData } from '@/features/profile/schemas/profile.schema';

// `checkout-quote-and-address-guards` A3 / B-07: the checkout keeps the
// address the buyer chose. The picker's Radix select and the address form are
// stubbed so the test drives selection and creation directly.
jest.mock('@/store/useCartStore');
jest.mock('@/reusable/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select aria-label="Endereço" value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}));
jest.mock('@/features/profile/components/AddressForm', () => ({
  AddressForm: ({ onSubmit }: { onSubmit: (d: AddressData) => void }) => (
    <button
      type="button"
      onClick={() =>
        onSubmit({ zipCode: '20010-000', street: 'Rua Nova', number: '5', complement: '', neighborhood: 'Centro', city: 'Rio de Janeiro', state: 'RJ', isMain: false })
      }
    >
      stub-submit
    </button>
  ),
}));

const mockGetAddresses = getUserAddressesAction as jest.Mock;
const mockCreate = createAddressAction as jest.Mock;
const setSelectedAddressId = jest.fn();

const row = (id: string, street: string, isMain: boolean) => ({
  id,
  cep: '01000-000',
  street,
  number: '10',
  complement: null,
  district: 'Centro',
  city: 'São Paulo',
  state: 'SP',
  isMain,
});
const MAIN = row('addr-main', 'Rua Principal', true);
const OTHER = row('addr-other', 'Rua Secundária', false);

function withPersisted(selectedAddressId: string | null) {
  (useCartStore as unknown as jest.Mock).mockReturnValue({ selectedAddressId, setSelectedAddressId, setCheckoutShippingCost: jest.fn() });
}

describe('AddressSelector keeps the chosen address', () => {
  beforeEach(() => {
    setSelectedAddressId.mockClear();
    mockGetAddresses.mockReset();
    mockCreate.mockReset();
  });

  it('starts from the persisted selection after a remount, not from the main address', async () => {
    withPersisted('addr-other');
    mockGetAddresses.mockResolvedValue({ data: [MAIN, OTHER] });

    render(<AddressSelector />);

    await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveValue('addr-other'));
    expect(setSelectedAddressId).not.toHaveBeenCalledWith('addr-main');
    expect(setSelectedAddressId).toHaveBeenLastCalledWith('addr-other');
  });

  it('falls back to the main address when the persisted one no longer exists', async () => {
    withPersisted('addr-deleted');
    mockGetAddresses.mockResolvedValue({ data: [OTHER, MAIN] });

    render(<AddressSelector />);

    await waitFor(() => expect(setSelectedAddressId).toHaveBeenLastCalledWith('addr-main'));
  });

  it('selects an address created in the picker', async () => {
    withPersisted('addr-main');
    const NEW = { ...row('addr-new', 'Rua Nova', false), cep: '20010-000', city: 'Rio de Janeiro', state: 'RJ' };
    mockGetAddresses.mockResolvedValueOnce({ data: [MAIN] }).mockResolvedValue({ data: [MAIN, NEW] });
    mockCreate.mockResolvedValue({ success: true, id: 'addr-new' });

    render(<AddressSelector />);
    await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveValue('addr-main'));

    fireEvent.change(screen.getByLabelText('Endereço'), { target: { value: 'add_new' } });
    fireEvent.click(await screen.findByRole('button', { name: 'stub-submit' }));

    await waitFor(() => expect(setSelectedAddressId).toHaveBeenLastCalledWith('addr-new'));
    expect(screen.getByLabelText('Endereço')).toHaveValue('addr-new');
  });
});
