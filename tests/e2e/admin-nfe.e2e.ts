import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

// One tagged run of seed data per spec file — every fixture row is created
// fresh per test, so no `test.describe.configure({ mode: 'serial' })` is
// needed (no shared mutable fixture across tests).
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-nfe-search-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E NFe Search Admin',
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

async function seedCustomerAndOrder(name: string): Promise<{ userId: string; orderId: string }> {
  const userId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  await db.orm.public.User.create({
    id: userId,
    email: `${userId}@test.com`,
    name,
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'PAYMENT_APPROVED',
    subtotal: '100.00',
    shipping: '15.00',
    discount: '0.00',
    total: '115.00',
    updatedAt: new Date(),
  });
  return { userId, orderId };
}

async function seedFiscalDocument(orderId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.FiscalDocument.create({
    id,
    orderId,
    ref: `pedido-${orderId}`,
    status: 'AUTHORIZED',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return id;
}

test.describe('Admin NF-e search', () => {
  test('an admin navigates via the sidebar, filters by status and by customer, and opens a DANFE link', async ({ page }) => {
    const authorizedCustomer = `Cliente NFe E2E Autorizada ${RUN}`;
    const pendingCustomer = `Cliente NFe E2E Pendente ${RUN}`;

    const authorized = await seedCustomerAndOrder(authorizedCustomer);
    const pending = await seedCustomerAndOrder(pendingCustomer);

    const numeroAuthorized = `${RUN}-1`;
    await seedFiscalDocument(authorized.orderId, {
      numero: numeroAuthorized,
      chave: `chave-${authorized.orderId}`,
      status: 'AUTHORIZED',
      xmlS3Key: `nfe/${authorized.orderId}.xml`,
      danfeS3Key: `nfe/${authorized.orderId}.pdf`,
      authorizedAt: new Date(),
    });
    const numeroPending = `${RUN}-2`;
    await seedFiscalDocument(pending.orderId, {
      numero: numeroPending,
      chave: null,
      status: 'PENDING',
      authorizedAt: null,
    });

    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);

    await page.getByRole('link', { name: 'Notas Fiscais' }).click();
    await expect(page).toHaveURL(/\/admin\/nfe$/);
    await expect(page.getByRole('heading', { name: 'Notas Fiscais' })).toBeVisible();

    // Filter by status: only the AUTHORIZED document's row should show.
    await page.getByLabel('Filtrar por status').click();
    await page.getByRole('option', { name: 'Autorizada' }).click();
    await expect(page.getByText(numeroAuthorized)).toBeVisible();
    await expect(page.getByText(numeroPending)).not.toBeVisible();

    // Switch back to "Todos os status", then filter by customer name.
    await page.getByLabel('Filtrar por status').click();
    await page.getByRole('option', { name: 'Todos os status' }).click();
    await expect(page.getByText(numeroPending)).toBeVisible();

    await page.getByPlaceholder('Buscar por nome, e-mail ou CPF...').fill(pendingCustomer);
    await expect(page.getByText(numeroPending)).toBeVisible();
    await expect(page.getByText(numeroAuthorized)).not.toBeVisible();

    await page.getByPlaceholder('Buscar por nome, e-mail ou CPF...').fill(authorizedCustomer);
    await expect(page.getByText(numeroAuthorized)).toBeVisible();

    const danfeLink = page.getByRole('link', { name: 'Ver DANFE' });
    await expect(danfeLink).toBeVisible();
    await expect(danfeLink).toHaveAttribute('href', /.+/);
  });
});
