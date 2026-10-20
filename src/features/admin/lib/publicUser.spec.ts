import { toPublicUser } from './publicUser';

describe('toPublicUser', () => {
  it('re-masks stored 11-digit CPF to 000.000.000-00', () => {
    const user = {
      id: 'u1',
      name: 'Test User',
      email: 'test@example.com',
      phone: null,
      cpf: '52998224725',
      authProvider: 'LOCAL',
      role: 'CUSTOMER',
      createdAt: new Date(),
      updatedAt: new Date(),
      passwordHash: 'secret-hash',
    };

    const result = toPublicUser(user);

    expect(result.cpf).toBe('529.982.247-25');
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('preserves null CPF as null', () => {
    const user = {
      id: 'u1',
      name: 'Test User',
      email: 'test@example.com',
      phone: null,
      cpf: null,
      authProvider: 'LOCAL',
      role: 'CUSTOMER',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = toPublicUser(user);

    expect(result.cpf).toBeNull();
  });
});
