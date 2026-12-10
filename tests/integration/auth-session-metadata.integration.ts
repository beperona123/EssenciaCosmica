import crypto from 'crypto';
import { db } from '@/prisma/db';
import { AuthService } from '@/services/auth.service';
import { hashPassword } from '@/lib/auth/password';

describe('AuthSession metadata persistence (integration)', () => {
  it('persists ipAddress, normalized userAgent, and createdAt immediately on Session creation without needing a refresh', async () => {
    const email = `meta-login-${crypto.randomUUID()}@example.com`;
    const password = 'StrongPassword1#';
    const passwordHash = await hashPassword(password);

    const user = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email,
      name: 'Meta Buyer',
      passwordHash,
      role: 'CUSTOMER',
      authProvider: 'LOCAL',
      updatedAt: new Date(),
    });

    const longUa = `  Mozilla/5.0 ${'A'.repeat(600)}  `;
    const { refreshToken } = await AuthService.login(email, password, '203.0.113.42', {
      userAgent: longUa,
    });

    const hash = AuthService.hashValue(refreshToken);
    const session = await db.orm.public.Session.where({ refreshTokenHash: hash }).first();

    expect(session).not.toBeNull();
    expect(session?.userId).toBe(user.id);
    expect(session?.ipAddress).toBe('203.0.113.42');
    expect(session?.userAgent).toBe(`Mozilla/5.0 ${'A'.repeat(500)}`);
    expect(session?.userAgent?.length).toBe(512);
    expect(session?.createdAt).toBeTruthy();

    const originalExpiresAt = new Date(session!.expiresAt).getTime();

    // Refresh without userAgent preserves the existing userAgent and keeps absolute expiresAt unchanged
    const refreshed = await AuthService.refreshSession(refreshToken, 'storefront', '203.0.113.99', '   ');
    expect(refreshed.expiresAt.getTime()).toBe(originalExpiresAt);

    const updated = await db.orm.public.Session.where({ id: session!.id }).first();
    expect(updated?.ipAddress).toBe('203.0.113.99');
    expect(updated?.userAgent).toBe(`Mozilla/5.0 ${'A'.repeat(500)}`);
    expect(new Date(updated!.expiresAt).getTime()).toBe(originalExpiresAt);
  });

  it('persists ipAddress and userAgent on googleLoginOrRegister', async () => {
    const email = `meta-google-${crypto.randomUUID()}@example.com`;
    const { refreshToken } = await AuthService.googleLoginOrRegister(email, 'Google Meta', {
      ipAddress: '198.51.100.77',
      userAgent: 'Safari/17.4 Mobile',
    });

    const hash = AuthService.hashValue(refreshToken);
    const session = await db.orm.public.Session.where({ refreshTokenHash: hash }).first();

    expect(session).not.toBeNull();
    expect(session?.ipAddress).toBe('198.51.100.77');
    expect(session?.userAgent).toBe('Safari/17.4 Mobile');
  });
});
