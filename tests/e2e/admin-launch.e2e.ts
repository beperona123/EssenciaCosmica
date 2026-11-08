import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { hashPassword } from '../../src/lib/auth/password';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-launch-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  const phone = '11999999999';
  const cpf = `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11);

  await executeRawUnsafe(`
    INSERT INTO "User" ("id", "email", "name", "passwordHash", "phone", "cpf", "role", "updatedAt")
    VALUES ('${userId}', '${email}', 'E2E Launch Admin', '${passwordHash}', '${phone}', '${cpf}', 'ADMIN', NOW());
  `);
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

test.describe('Admin Store Launch & Pre-Launch Gating', () => {
  test.describe.configure({ mode: 'serial' });

  test.afterAll(async () => {
    await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-launch-e2e-${RUN}-%';`);
  });

  test('gates unauthenticated public traffic before launch, coordinates launch checklist, and opens storefront gate', async ({
    browser,
    page,
  }) => {
    // 1. Ensure store is configured and unlaunched initially
    await executeRawUnsafe(`
      UPDATE "StoreConfig"
      SET "isLaunched" = false,
          "launchedAt" = null,
          "cnpj" = '12345678000190',
          "razaoSocial" = 'Essência Cósmica LTDA',
          "inscricaoEstadual" = '123456789',
          "logradouro" = 'Rua das Flores',
          "numero" = '123',
          "bairro" = 'Centro',
          "municipio" = 'São Paulo',
          "cep" = '01001000',
          "uf" = 'SP',
          "superFreteFromCep" = '01001000',
          "superFretePlatformName" = 'EssenciaCosmica',
          "superFreteContactEmail" = 'contato@essenciacosmica.com'
      WHERE id = 'store';
    `);

    // Ensure at least one packaging option is non-placeholder
    await executeRawUnsafe(`
      UPDATE "PackagingOption"
      SET "isPlaceholder" = false, "isActive" = true
      WHERE id = (SELECT id FROM "PackagingOption" WHERE "isActive" = true LIMIT 1);
    `);

    // 2. Anonymous visitor from external IP visits storefront before launch
    const publicContext = await browser.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.195' },
    });
    const publicPage = await publicContext.newPage();

    await publicPage.goto('/');
    await expect(publicPage).toHaveURL(/.*\/em-breve/);
    await expect(publicPage.getByTestId('coming-soon-container')).toBeVisible();
    await expect(publicPage.getByText(/portal em preparação/i)).toBeVisible();

    // 3. Admin logs in and checks checklist
    const adminEmail = await createAdmin();
    await signIn(page, adminEmail);

    // Update store config via the admin API to ensure in-memory cache is fresh
    await page.request.patch('/api/admin/config', {
      data: {
        cnpj: '12345678000190',
        razaoSocial: 'Essência Cósmica LTDA',
        inscricaoEstadual: '123456789',
        logradouro: 'Rua das Flores',
        numero: '123',
        bairro: 'Centro',
        municipio: 'São Paulo',
        cep: '01001000',
        uf: 'SP',
        superFreteFromCep: '01001000',
        superFretePlatformName: 'EssenciaCosmica',
        superFreteContactEmail: 'contato@essenciacosmica.com',
      },
    });

    await page.goto('/admin/lancamento');
    await expect(page.getByRole('heading', { name: /lançamento da loja/i })).toBeVisible();
    await expect(page.getByText(/loja em pré-lançamento/i)).toBeVisible();

    // All criteria are met, so the launch button is enabled
    const launchButton = page.locator('#launch-store-button');
    await expect(launchButton).toBeVisible();
    await expect(launchButton).toBeEnabled();

    // 4. Admin launches the store
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/admin/store/launch') && r.request().method() === 'POST' && r.status() === 200,
      ),
      launchButton.click(),
    ]);

    await expect(page.getByText(/loja oficialmente lançada/i)).toBeVisible();
    await expect(page.locator('#launch-store-button')).toBeHidden();

    // 5. Public visitor now visits storefront - gate is open!
    await publicPage.goto('/');
    await expect(publicPage).toHaveURL(/\/(?!em-breve)/);
    await expect(publicPage.getByTestId('coming-soon-container')).toBeHidden();

    await publicContext.close();
  });
});
