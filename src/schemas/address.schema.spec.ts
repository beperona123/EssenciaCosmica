import { addressTextField, numberField, cepField, addressSchema } from './address.schema';

describe('shared address field rules', () => {
  const neighbourhood = addressTextField('Bairro é obrigatório');

  it.each([
    'Jardim Primavera II',
    "Santa Bárbara d'Oeste",
    'Santa Bárbara d’Oeste',
    'Vila São José (Distrito)',
    'Embu-Guaçu',
    'Setor Sul Qd. 12',
    'Rua 7 de Setembro, 1º andar',
  ])('accepts real place text: %s', (value) => {
    expect(neighbourhood.safeParse(value).success).toBe(true);
  });

  it.each(['', '   ', '<script>alert(1)</script>', 'Rua {x}', 'a;b'])('rejects %j', (value) => {
    expect(neighbourhood.safeParse(value).success).toBe(false);
  });

  it('keeps the field-specific required message', () => {
    expect(neighbourhood.safeParse('').error?.issues[0]?.message).toBe('Bairro é obrigatório');
  });

  it('trims surrounding whitespace', () => {
    expect(neighbourhood.parse('  Centro  ')).toBe('Centro');
  });

  it.each(['1', '1000', 'S/N', 's/n', '12A', 'Km 12', '12-B'])('accepts number %s', (value) => {
    expect(numberField.safeParse(value).success).toBe(true);
  });

  it.each(['', '<1>', '12345678901'])('rejects number %j', (value) => {
    expect(numberField.safeParse(value).success).toBe(false);
  });

  it('CEP keeps the masked 00000-000 format', () => {
    expect(cepField.safeParse('01310-100').success).toBe(true);
    expect(cepField.safeParse('01310100').success).toBe(false);
  });
});

describe('addressSchema (address book actions)', () => {
  const valid = {
    cep: '01310-100',
    street: 'Avenida Paulista',
    number: 'S/N',
    district: 'Jardim Primavera II',
    city: "Santa Bárbara d'Oeste",
    state: 'SP',
  };

  it('accepts a real address', () => {
    expect(addressSchema.safeParse(valid).success).toBe(true);
  });

  it('accepts only one of the 27 UFs', () => {
    expect(addressSchema.safeParse({ ...valid, state: 'XX' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, state: 'sp' }).success).toBe(false);
  });

  it.each(['street', 'number', 'district', 'city'])('still requires %s', (field) => {
    expect(addressSchema.safeParse({ ...valid, [field]: '' }).success).toBe(false);
  });
});
