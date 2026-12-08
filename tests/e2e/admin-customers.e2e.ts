import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-customers-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Customers Admin',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  return email;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/admin/login');
  await expectHydrated(page.locator('#admin-email'));
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD);
  await page.locator('#admin-login-submit').click();
  await expect(page.locator('#admin-mfa-code')).toBeVisible();
  await page.locator('#admin-mfa-code').fill(MFA_CODE);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin/auth/verify-otp') && r.status() === 200),
    page.locator('#admin-mfa-submit').click(),
  ]);
}

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

async function seedCustomer(name: string, email: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.User.create({
    id,
    name,
    email,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  return id;
}

async function seedAddress(userId: string): Promise<void> {
  await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId,
    cep: '01001-000',
    street: `Rua ${RUN}`,
    number: '42',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
}

async function seedOrder(userId: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Order.create({
    id,
    userId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '0',
    discount: '0',
    total: '100',
    updatedAt: new Date(),
  });
  return id;
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "Order" WHERE "userId" IN (SELECT id FROM "User" WHERE email LIKE '%${RUN}%');`);
  await executeRawUnsafe(`DELETE FROM "Address" WHERE "userId" IN (SELECT id FROM "User" WHERE email LIKE '%${RUN}%');`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE '%${RUN}%';`);
});

test.describe('Admin Customers', () => {
  test('searches the customer list by name and opens a customer detail', async ({ page }) => {
    const needleName = `Cliente Alvo ${RUN}`;
    const otherName = `Cliente Oculto ${RUN}`;
    const needleId = await seedCustomer(needleName, `alvo-${RUN}@test.com`);
    await seedCustomer(otherName, `oculto-${RUN}@test.com`);
    await seedAddress(needleId);
    await seedOrder(needleId);

    await signIn(page, await createAdmin());
    await page.goto('/admin/users');
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: /clientes/i })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: needleName })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: otherName })).toBeVisible();

    // Search narrows the list in the DB (debounced 300ms client-side).
    await page.locator('#users-search').fill(`Alvo ${RUN}`);
    await expect(page.getByRole('row').filter({ hasText: needleName })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: otherName })).toHaveCount(0);

    // Order count column reflects the one seeded order.
    await expect(page.getByRole('row').filter({ hasText: needleName })).toContainText('1');

    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/admin/users/${needleId}`) && r.status() === 200),
      page.getByRole('row').filter({ hasText: needleName }).getByRole('button', { name: /ver/i }).click(),
    ]);

    await expect(page).toHaveURL(new RegExp(`/admin/users/${needleId}$`));
    await expect(page.getByRole('heading', { name: needleName })).toBeVisible();
    await expect(page.getByText(/informações pessoais/i)).toBeVisible();
    await expect(page.getByText(`alvo-${RUN}@test.com`).filter({ visible: true })).toBeVisible();
    await expect(page.getByText(/endereço principal/i)).toBeVisible();
    await expect(page.getByText(`Rua ${RUN}, 42`)).toBeVisible();
    await expect(page.getByText(/pedidos \(1\)/i)).toBeVisible();
  });
});
