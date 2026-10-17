import crypto from 'node:crypto';
import { db } from '@/prisma/db';
import { normalizeAuthProviders } from '../../scripts/normalize-auth-providers';

describe('normalizeAuthProviders Integration (Postgres)', () => {
  it('normalizes lowercase/untrimmed authProvider rows to uppercase and is idempotent', async () => {
    const u1 = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'User Lower Local',
      email: 'lower-local@test.com',
      authProvider: 'local',
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    const u2 = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'User Upper Local',
      email: 'upper-local@test.com',
      authProvider: 'LOCAL',
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    const u3 = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'User Lower Google',
      email: 'lower-google@test.com',
      authProvider: 'google',
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    const u4 = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      name: 'User Untrimmed',
      email: 'untrimmed@test.com',
      authProvider: ' local ',
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    // First run: should update the 3 rows that need normalization
    const firstRunUpdated = await normalizeAuthProviders();
    expect(firstRunUpdated).toBe(3);

    // Verify all rows in DB are now uppercase
    const [row1, row2, row3, row4] = await Promise.all([
      db.orm.public.User.where({ id: u1.id }).first(),
      db.orm.public.User.where({ id: u2.id }).first(),
      db.orm.public.User.where({ id: u3.id }).first(),
      db.orm.public.User.where({ id: u4.id }).first(),
    ]);

    expect(row1?.authProvider).toBe('LOCAL');
    expect(row2?.authProvider).toBe('LOCAL');
    expect(row3?.authProvider).toBe('GOOGLE');
    expect(row4?.authProvider).toBe('LOCAL');

    // Second run: idempotent, updates 0 rows
    const secondRunUpdated = await normalizeAuthProviders();
    expect(secondRunUpdated).toBe(0);
  });
});
