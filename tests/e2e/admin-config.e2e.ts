import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { prisma } from '../../src/lib/prisma';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-config-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await prisma.user.create({
    data: {
      id: crypto.randomUUID(),
      email,
      name: 'E2E Config Admin',
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      phone: '11999999999',
      cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
      role: 'ADMIN',
      updatedAt: new Date(),
    },
  });
  return email;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/admin/login');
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

test.afterAll(async () => {
  await prisma.$executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-config-e2e-${RUN}-%';`);
});

test.describe('Admin Store Config', () => {
  test('edits the sender CEP and the tax regime, reloads, and sees the values persisted', async ({ page }) => {
    await signIn(page, await createAdmin());
    await page.goto('/admin/config');

    const cepInput = page.getByLabel(/CEP de origem \(SuperFrete\)/i);
    await expect(cepInput).toBeVisible();

    // The singleton is fresh (blank defaults) on first load — every other
    // required field must carry a valid value too, or the client-side
    // validation blocks the save entirely. A real first-time admin fills the
    // whole form in one pass; only the sender CEP and regime are the fields
    // this test asserts persisted after reload.
    await page.getByLabel('CNPJ').fill('12345678000190');
    await page.getByLabel('Razão Social').fill('Essência Cósmica LTDA');
    await page.getByLabel('CEP do emitente').fill('01001000');
    await page.getByLabel('UF').fill('SP');
    await page.getByLabel('E-mail de contato').fill('contato@essenciacosmica.com');
    await page.getByLabel('Serviços padrão').fill('1,2,17');

    await cepInput.fill('04567000');

    await page.getByRole('combobox', { name: /Regime Tributário/i }).click();
    await page.getByRole('option', { name: /Regime Normal/i }).click();

    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/config') && r.request().method() === 'PATCH' && r.status() === 200,
      ),
      page.getByRole('button', { name: 'Salvar Alterações' }).click(),
    ]);
    await expect(page.getByText(/configurações salvas com sucesso/i)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel(/CEP de origem \(SuperFrete\)/i)).toHaveValue('04567000');
    await expect(page.getByRole('combobox', { name: /Regime Tributário/i })).toContainText(/Regime Normal/i);
  });
});
