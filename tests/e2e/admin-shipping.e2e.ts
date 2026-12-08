import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { executeRawUnsafe } from './raw-sql';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

// Fixed states this spec exercises — reset afterward since `ShippingRule` has
// exactly one row per Brazilian state (no create/delete route) rather than
// per-test rows this suite can delete outright.
const TEST_STATES = ['SP', 'AC'];

async function createAdmin(): Promise<string> {
  const email = `admin-shipping-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Shipping Admin',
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

async function resetTestStates(): Promise<void> {
  const list = TEST_STATES.map((s) => `'${s}'`).join(',');
  await executeRawUnsafe(`DELETE FROM "ShippingRule" WHERE state IN (${list});`);
}

test.beforeAll(async () => {
  await resetTestStates();
});

test.afterAll(async () => {
  await resetTestStates();
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-shipping-e2e-${RUN}-%';`);
});

test.describe('Admin Shipping', () => {
  // Both tests here share the fixed SP/AC ShippingRule rows reset in the file-scoped
  // beforeAll/afterAll above. With fullyParallel + multiple workers those hooks run once
  // per worker, so without serial mode concurrent workers race the same rows. Force a
  // single worker for this file so the shared-row reset/assertions never overlap.
  test.describe.configure({ mode: 'serial' });

  test('edits a price, saves, and the value persists across reload', async ({ page }) => {
    await signIn(page, await createAdmin());
    await page.goto('/admin/shipping');

    const spInput = page.getByLabel('Preço frete SP');
    await expect(spInput).toBeVisible();

    await spInput.fill('37.90');
    await expect(page.locator('#shipping-save-all')).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/shipping') && r.request().method() === 'PATCH' && r.status() === 200),
      page.locator('#shipping-save-all').click(),
    ]);
    await expect(page.getByText(/preços de frete salvos com sucesso/i)).toBeVisible();

    // The save button disappears once the dirty state clears (nothing left to save).
    await expect(page.locator('#shipping-save-all')).toHaveCount(0);

    await page.reload();
    await expect(page.getByLabel('Preço frete SP')).toHaveValue('37.90');
  });

  test('toggles a state to inactive and back, persisting each change', async ({ page }) => {
    await signIn(page, await createAdmin());
    await page.goto('/admin/shipping');

    const row = page.getByRole('row').filter({ has: page.getByLabel('Preço frete AC') });
    await expect(row).toBeVisible();
    await expect(row.getByText('Ativa', { exact: true })).toBeVisible();

    await row.getByRole('button', { name: /desativar/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/desativar frete para ac/i);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipping/') && r.request().method() === 'PATCH' && r.status() === 200),
      dialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(page.getByText(/ac desativado/i)).toBeVisible();
    await expect(row.getByText('Inativa', { exact: true })).toBeVisible();

    await page.reload();
    const reloadedRow = page.getByRole('row').filter({ has: page.getByLabel('Preço frete AC') });
    await expect(reloadedRow.getByText('Inativa', { exact: true })).toBeVisible();

    // Reactivate so the fixed state row is left in its default active state.
    await reloadedRow.getByRole('button', { name: /ativar/i }).click();
    const reactivateDialog = page.getByRole('dialog');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/shipping/') && r.request().method() === 'PATCH' && r.status() === 200),
      reactivateDialog.getByRole('button', { name: /confirmar/i }).click(),
    ]);
    await expect(reloadedRow.getByText('Ativa', { exact: true })).toBeVisible();
  });
});
