import crypto from 'crypto';
import { db } from '@/prisma/db';
import { redis } from '@/lib/redis';
import { ValidationError } from '@/lib/errors';
import { AddressService } from '@/services/address.service';
import { AuthService } from '@/services/auth.service';

/**
 * `address-cep-autofill` — "Saved addresses match their CEP". Runs on the
 * `MOCK_CEP_LOOKUP` fixtures (tests/integration/setup.ts): 01310-100 is
 * Avenida Paulista, São Paulo/SP; 99999-999 doesn't exist; 00000-001 is
 * "unavailable". Profile completion checks the CEP in `completeProfileAction`,
 * before any write — covered in src/actions/profileActions.spec.ts.
 */
const PAULISTA = { cep: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', state: 'SP' };

async function createUser() {
  const user = await db.orm.public.User.create({
    id: crypto.randomUUID(),
    name: 'CEP User',
    email: `cep-${crypto.randomUUID()}@test.com`,
    phone: '(11) 99999-9999',
    cpf: Math.floor(Math.random() * 100000000000).toString().padStart(11, '0'),
    updatedAt: new Date(),
  });
  return user.id;
}

const addressCount = async (userId: string) =>
  (await db.orm.public.Address.where({ userId }).all()).length;

describe('address book (AddressService)', () => {
  it('saves an address that matches its CEP, accents and case aside', async () => {
    const userId = await createUser();
    await AddressService.createAddress(userId, { ...PAULISTA, city: 'sao paulo' });
    expect(await addressCount(userId)).toBe(1);
  });

  it('refuses a UF that differs from the CEP and saves nothing', async () => {
    const userId = await createUser();
    await expect(AddressService.createAddress(userId, { ...PAULISTA, state: 'RJ' })).rejects.toThrow(
      new ValidationError('O estado não corresponde ao CEP. Este CEP é de SP — São Paulo.'),
    );
    expect(await addressCount(userId)).toBe(0);
  });

  it('saves a city the buyer corrected, logging a warning without personal data', async () => {
    // The integration runtime has no `jest` global: collect console.warn by hand.
    const warned: unknown[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warned.push(...args);
    };
    try {
      const userId = await createUser();
      await AddressService.createAddress(userId, { ...PAULISTA, city: 'Campinas' });
      expect(await addressCount(userId)).toBe(1);
      expect(warned.length).toBeGreaterThan(0);
      expect(warned.join(' ')).not.toMatch(/Campinas|Paulista|01310/);
    } finally {
      console.warn = originalWarn;
    }
  });

  it('refuses a CEP that does not exist', async () => {
    const userId = await createUser();
    await expect(AddressService.createAddress(userId, { ...PAULISTA, cep: '99999-999' })).rejects.toThrow(
      'CEP não encontrado.',
    );
    expect(await addressCount(userId)).toBe(0);
  });

  it('accepts the address when the lookup is unavailable', async () => {
    const userId = await createUser();
    await AddressService.createAddress(userId, { ...PAULISTA, cep: '00000-001', city: 'Qualquer', state: 'RJ' });
    expect(await addressCount(userId)).toBe(1);
  });

  it('checks an update against the stored CEP when only the UF changes', async () => {
    const userId = await createUser();
    const address = await AddressService.createAddress(userId, PAULISTA);

    await expect(AddressService.updateAddress(userId, address.id, { state: 'RJ' })).rejects.toThrow(
      'O estado não corresponde ao CEP. Este CEP é de SP — São Paulo.',
    );
    const stored = await db.orm.public.Address.where({ id: address.id }).first();
    expect(stored?.state).toBe('SP');
  });

  it('a full-address update that only changes the number is not re-checked (the UI always sends every field)', async () => {
    const userId = await createUser();
    // Stored before this check existed, with a city that doesn't match its CEP.
    const legacy = await db.orm.public.Address.create({
      id: crypto.randomUUID(),
      userId,
      ...PAULISTA,
      city: 'Campinas',
      isMain: true,
    });

    await AddressService.updateAddress(userId, legacy.id, { ...PAULISTA, city: 'Campinas', number: '12A' });
    const stored = await db.orm.public.Address.where({ id: legacy.id }).first();
    expect(stored?.number).toBe('12A');
  });

  it('does not look the CEP up for an update that leaves CEP, city and UF alone', async () => {
    const userId = await createUser();
    // Saved while the lookup was unavailable, so it would not pass a fresh check.
    const address = await AddressService.createAddress(userId, { ...PAULISTA, cep: '00000-001', city: 'Qualquer', state: 'RJ' });

    await AddressService.updateAddress(userId, address.id, { number: '12A' });
    const stored = await db.orm.public.Address.where({ id: address.id }).first();
    expect(stored?.number).toBe('12A');
  });
});

describe('registration (AuthService.register)', () => {
  const email = 'cep-register@test.com';
  const data = (address: typeof PAULISTA) => ({
    agreeToTerms: true as const,
    email,
    password: 'Password123!',
    name: 'CEP Register',
    phone: '(11) 99999-9999',
    address,
  });

  beforeEach(async () => {
    await redis.set('register_token:cep-token', email, 'EX', 1800);
  });

  it('refuses a CEP that does not exist and creates no user', async () => {
    await expect(AuthService.register(data({ ...PAULISTA, cep: '99999-999' }), 'cep-token')).rejects.toThrow(
      'CEP não encontrado.',
    );
    expect(await db.orm.public.User.where({ email }).first()).toBeFalsy();
  });

  it('registers with a matching address', async () => {
    await AuthService.register(data(PAULISTA), 'cep-token');
    expect(await db.orm.public.User.where({ email }).first()).toBeTruthy();
  });
});
