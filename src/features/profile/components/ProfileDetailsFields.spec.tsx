import '@testing-library/jest-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { Form } from '@/reusable/ui/form';
import { lookupCepAction } from '@/actions/addressActions';
import { useCepAutofill } from '@/features/address/hooks/useCepAutofill';
import { ProfileDetailsFields } from './ProfileDetailsFields';
import { profileDetailsSchema } from '../schemas/profileDetails.schema';

function Harness() {
  const form = useForm({
    defaultValues: { cpf: '', phone: '', cep: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '' },
  });
  const cepAutofill = useCepAutofill(form);
  return (
    <Form {...form}>
      <form>
        <ProfileDetailsFields cepAutofill={cepAutofill} />
      </form>
    </Form>
  );
}

const VALID = {
  cpf: '111.444.777-35',
  phone: '(11) 99999-9999',
  cep: '01310-100',
  street: 'Av. Paulista',
  number: '1000',
  complement: '',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

describe('ProfileDetailsFields (complete-profile-page-redesign D1/D2)', () => {
  it('groups the fields under "Seus dados" and "Endereço de entrega"', () => {
    render(<Harness />);
    expect(screen.getByRole('heading', { name: 'Seus dados' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Endereço de entrega' })).toBeInTheDocument();
  });

  it('renders the nine fields in reading order, CEP first in the address', () => {
    const { container } = render(<Harness />);
    const names = Array.from(container.querySelectorAll('input, select')).map((input) => input.getAttribute('name'));
    expect(names).toEqual(['cpf', 'phone', 'cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state']);
  });

  it('labels every field', () => {
    render(<Harness />);
    for (const label of ['CPF', 'Telefone', 'CEP', 'Rua', 'Número', 'Complemento (opcional)', 'Bairro', 'Cidade', 'Estado']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });
});

describe('ProfileDetailsFields — CEP autofill and the UF selector (address-cep-autofill)', () => {
  const lookup = lookupCepAction as jest.Mock;
  beforeEach(() => lookup.mockReset());

  it('offers the UF as a selector of the 27 federative units', () => {
    render(<Harness />);
    const select = screen.getByRole('combobox', { name: 'Estado' });
    expect(within(select).getAllByRole('option')).toHaveLength(28);
  });

  it('typing a CEP fills the address and locks city and UF in a recessed style', async () => {
    lookup.mockResolvedValue({
      status: 'found',
      address: { cep: '01310100', street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' },
    });
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('CEP'), '01310100');

    await waitFor(() => expect(screen.getByLabelText('Cidade')).toHaveValue('São Paulo'));
    expect(screen.getByLabelText('Rua')).toHaveValue('Avenida Paulista');
    expect(screen.getByLabelText('Bairro')).toHaveValue('Bela Vista');
    expect(screen.getByLabelText('Cidade')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Estado')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Estado')).toHaveValue('SP — São Paulo');
    expect(screen.getByLabelText('Rua')).not.toHaveAttribute('readonly');
    // Recessed, not annotated (address-cep-autofill D5): no visible note, no
    // dashed edge, a lock on each field, and the reason in its description.
    expect(screen.queryByText('Cidade e estado preenchidos pelo CEP.')).not.toBeInTheDocument();
    for (const label of ['Cidade', 'Estado']) {
      const field = screen.getByLabelText(label);
      expect(field.className).not.toMatch(/border-dashed/);
      expect(field).toHaveAccessibleDescription(/preenchido pelo CEP/i);
      expect(field.parentElement?.querySelector('[data-locked-icon]')).not.toBeNull();
    }
    expect(screen.getByLabelText('Rua')).not.toHaveAccessibleDescription(/preenchido pelo CEP/i);
    expect(screen.getByLabelText('Número')).toHaveFocus();
  });

  it('a lookup outage says so and leaves every field editable', async () => {
    lookup.mockResolvedValue({ status: 'unavailable' });
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('CEP'), '00000001');

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Preencha o endereço manualmente'));
    expect(screen.getByLabelText('Cidade')).not.toHaveAttribute('readonly');
    expect(screen.getByRole('combobox', { name: 'Estado' })).toBeInTheDocument();
  });
});

describe('profileDetailsSchema — the one validation both forms share', () => {
  it('accepts a complete, well-formed profile', () => {
    expect(profileDetailsSchema.safeParse(VALID).success).toBe(true);
  });

  it.each([
    ['number', 'S/N'],
    ['number', '12A'],
    ['neighborhood', 'Jardim Primavera II'],
    ['city', 'Embu-Guaçu'],
    ['city', "Santa Bárbara d'Oeste"],
  ])('accepts a real Brazilian address value: %s = %s', (field, value) => {
    expect(profileDetailsSchema.safeParse({ ...VALID, [field]: value }).success).toBe(true);
  });

  it.each([
    ['cpf', '111.444.777'],
    ['cpf', '111.444.777-36'],
    ['phone', '(11) 9999'],
    ['cep', '01310'],
    ['state', 'São Paulo'],
    ['street', ''],
    ['number', ''],
  ])('rejects an invalid %s', (field, value) => {
    expect(profileDetailsSchema.safeParse({ ...VALID, [field]: value }).success).toBe(false);
  });
});
