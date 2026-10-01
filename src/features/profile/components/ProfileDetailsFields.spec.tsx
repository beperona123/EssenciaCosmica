import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { Form } from '@/reusable/ui/form';
import { ProfileDetailsFields } from './ProfileDetailsFields';
import { profileDetailsSchema } from '../schemas/profileDetails.schema';

function Harness() {
  const form = useForm({
    defaultValues: { cpf: '', phone: '', cep: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '' },
  });
  return (
    <Form {...form}>
      <form>
        <ProfileDetailsFields />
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
    const names = Array.from(container.querySelectorAll('input')).map((input) => input.getAttribute('name'));
    expect(names).toEqual(['cpf', 'phone', 'cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state']);
  });

  it('labels every field', () => {
    render(<Harness />);
    for (const label of ['CPF', 'Telefone', 'CEP', 'Rua', 'Número', 'Complemento (opcional)', 'Bairro', 'Cidade', 'Estado']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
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
