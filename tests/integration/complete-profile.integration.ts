import { CURRENT_TERMS_VERSION } from '@/lib/legal/termsVersion';
import crypto from 'crypto';
import { db } from '@/prisma/db';
import { __mockCookieStore } from './__mocks__/next-headers';
import { signAccessToken } from '@/lib/auth/jwt';
import { completeProfileAction } from '@/actions/profileActions';
import { ProfileService } from '@/services/profile.service';

const VALID_CPF = '529.982.247-25';
const NORMALIZED_CPF = '52998224725';
const VALID_PAYLOAD = {
  agreeToTerms: true as const,
  cpf: VALID_CPF,
  phone: '(11) 98765-4321',
  address: {
    cep: '01310-100',
    street: 'Avenida Paulista',
    number: '1000',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
};

async function createTestUser(params: {
  email: string;
  role?: 'CUSTOMER' | 'ADMIN';
  cpf?: string | null;
  phone?: string | null;
}) {
  return await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email: params.email,
    name: 'Test User',
    role: params.role ?? 'CUSTOMER',
    cpf: params.cpf ?? null,
    phone: params.phone ?? null,
    authProvider: 'LOCAL',
    updatedAt: new Date(),
  });
}

async function signInAs(userId: string) {
  const token = await signAccessToken(
    {
      userId,
      role: 'CUSTOMER',
      firstName: 'Test',
      authProvider: 'LOCAL',
      isProfileComplete: false,
    },
    'storefront',
  );
  __mockCookieStore.set('accessToken', token);
}

describe('completeProfileAction integration (real PostgreSQL + Redis)', () => {
  beforeEach(async () => {
    __mockCookieStore.clear();
  });

  it('records the terms acceptance and its version (auth-terms-and-entry-fixes)', async () => {
    const customer = await createTestUser({ email: 'terms-accept@test.com', role: 'CUSTOMER' });
    await signInAs(customer.id);

    expect(await completeProfileAction(VALID_PAYLOAD)).toEqual({ success: true });

    const saved = await db.orm.public.User.where({ id: customer.id }).first();
    expect(saved?.termsAcceptedAt).toBeTruthy();
    expect(saved?.termsVersion).toBe(CURRENT_TERMS_VERSION);
  });

  it('without the acceptance → VALIDATION_ERROR and nothing is stored', async () => {
    const customer = await createTestUser({ email: 'terms-missing@test.com', role: 'CUSTOMER' });
    await signInAs(customer.id);

    const result = await completeProfileAction({ ...VALID_PAYLOAD, agreeToTerms: false });
    expect(result).toMatchObject({ code: 'VALIDATION_ERROR' });

    const saved = await db.orm.public.User.where({ id: customer.id }).first();
    expect(saved?.cpf).toBeNull();
    expect(saved?.termsAcceptedAt).toBeNull();
    expect(await db.orm.public.Address.where({ userId: customer.id }).all()).toHaveLength(0);
  });

  it('a customer completes with a CPF that another customer and an admin hold → success and stored as 11 digits', async () => {
    // Admin already holds this CPF
    await createTestUser({
      email: 'admin-cpf@test.com',
      role: 'ADMIN',
      cpf: VALID_PAYLOAD.cpf,
    });

    // Customer 1 completes with the same CPF
    const customer1 = await createTestUser({
      email: 'customer1-cpf@test.com',
      role: 'CUSTOMER',
    });
    await signInAs(customer1.id);

    const result1 = await completeProfileAction(VALID_PAYLOAD);
    expect(result1).toEqual({ success: true });

    const savedCustomer1 = await db.orm.public.User.where({ id: customer1.id }).first();
    expect(savedCustomer1?.cpf).toBe(NORMALIZED_CPF);

    // Customer 2 completes with the same CPF that both admin and customer 1 hold
    const customer2 = await createTestUser({
      email: 'customer2-cpf@test.com',
      role: 'CUSTOMER',
    });
    await signInAs(customer2.id);

    const result2 = await completeProfileAction(VALID_PAYLOAD);
    expect(result2).toEqual({ success: true });

    const savedCustomer2 = await db.orm.public.User.where({ id: customer2.id }).first();
    expect(savedCustomer2?.cpf).toBe(NORMALIZED_CPF);
  });

  it('an address write forced to fail leaves cpf, phone, and addresses unchanged (atomic rollback)', async () => {
    const customer = await createTestUser({
      email: 'rollback-customer@test.com',
      role: 'CUSTOMER',
      cpf: null,
      phone: null,
    });
    await signInAs(customer.id);

    // Force address step to throw
    const originalMethod = ProfileService.createOrUpdateMainAddress;
    ProfileService.createOrUpdateMainAddress = async () => {
      throw new Error('forced address persistence failure');
    };

    try {
      const result = await completeProfileAction(VALID_PAYLOAD);
      expect(result).toHaveProperty('error');

      const freshUser = await db.orm.public.User.where({ id: customer.id }).first();
      expect(freshUser?.phone).toBeNull();
      expect(freshUser?.cpf).toBeNull();

      const addresses = await db.orm.public.Address.where({ userId: customer.id }).all();
      expect(addresses).toHaveLength(0);
    } finally {
      ProfileService.createOrUpdateMainAddress = originalMethod;
    }
  });
});
