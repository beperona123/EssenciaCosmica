import { baseRegisterSchema, backendRegisterSchema } from './auth.schema';
import { correctedAddressSchema } from './address.schema';
import { addressSchema as profileAddressSchema } from '@/features/profile/schemas/profile.schema';
import { profileDetailsSchema } from '@/features/profile/schemas/profileDetails.schema';

/**
 * Every address schema composes the shared field rules (`address-cep-autofill`
 * D4): real address text is accepted, and the UF is one of the 27.
 */
const REAL = {
  street: 'Rua 7 de Setembro',
  number: 'S/N',
  neighborhood: 'Jardim Primavera II',
  city: "Santa Bárbara d'Oeste",
  state: 'SP',
};

describe('sign-up form schema (baseRegisterSchema)', () => {
  const pick = baseRegisterSchema.pick({ street: true, number: true, neighborhood: true, city: true, state: true });

  it('accepts a real address', () => {
    expect(pick.safeParse(REAL).success).toBe(true);
  });

  it('rejects a UF outside the 27', () => {
    expect(pick.safeParse({ ...REAL, state: 'XX' }).success).toBe(false);
  });
});

describe('registration server schema (backendRegisterSchema.address)', () => {
  const address = backendRegisterSchema.shape.address;
  const valid = { cep: '01310-100', street: REAL.street, number: REAL.number, district: REAL.neighborhood, city: REAL.city, state: 'SP' };

  it('accepts a real address', () => {
    expect(address.safeParse(valid).success).toBe(true);
  });

  it('rejects a UF outside the 27', () => {
    expect(address.safeParse({ ...valid, state: 'XX' }).success).toBe(false);
  });
});

describe('/completar-perfil schema (profileDetailsSchema)', () => {
  const pick = profileDetailsSchema.pick({ street: true, number: true, neighborhood: true, city: true, state: true });

  it('accepts a real address', () => {
    expect(pick.safeParse(REAL).success).toBe(true);
  });

  it('rejects a UF outside the 27 (case matters: the selector sends upper case)', () => {
    expect(pick.safeParse({ ...REAL, state: 'XX' }).success).toBe(false);
    expect(pick.safeParse({ ...REAL, state: 'sp' }).success).toBe(false);
  });
});

describe('/perfil address form schema (profile.schema addressSchema)', () => {
  const valid = { zipCode: '01310-100', ...REAL, complement: '', isMain: false };

  it('accepts a real address', () => {
    expect(profileAddressSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a UF outside the 27', () => {
    expect(profileAddressSchema.safeParse({ ...valid, state: 'XX' }).success).toBe(false);
  });
});

describe('admin corrected address (correctedAddressSchema)', () => {
  const valid = { cep: '01310100', street: REAL.street, number: REAL.number, district: REAL.neighborhood, city: REAL.city, state: 'SP' };

  it('accepts a real address with the unmasked CEP the admin page sends', () => {
    expect(correctedAddressSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a UF outside the 27', () => {
    expect(correctedAddressSchema.safeParse({ ...valid, state: 'XX' }).success).toBe(false);
  });
});
