import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { executeRawUnsafe } from './raw-sql';
import { hashPassword } from '../../src/lib/auth/password';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-categories-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Categories Admin',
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

test.afterAll(async () => {
  // Categories created here are never referenced by a product, so they can be removed outright.
  await executeRawUnsafe(`DELETE FROM "Category" WHERE name LIKE '%${RUN}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-categories-e2e-${RUN}-%';`);
});

test.describe('Admin Categories', () => {
  test('is reachable from the sidebar under Catálogo', async ({ page }) => {
    await signIn(page, await createAdmin());
    await page.goto('/admin/products');
    const categoriasLink = page.getByRole('link', { name: 'Categorias' });
    await expectHydrated(categoriasLink);
    await categoriasLink.click();
    await expect(page).toHaveURL(/\/admin\/categories$/);
    await expect(page.getByRole('heading', { name: 'Categorias' })).toBeVisible();
  });

  test('creates a category, then edits its name', async ({ page }) => {
    const name = `Velas ${RUN}`;
    const renamed = `Velas Aromáticas ${RUN}`;

    await signIn(page, await createAdmin());
    await page.goto('/admin/categories');
    await stillAnimations(page);

    // Create.
    const headerAction = page.locator('#admin-header-action');
    await expectHydrated(headerAction);
    await headerAction.click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toContainText(/nova categoria/i);
    await createDialog.getByLabel('Nome *').fill(name);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/categories') && r.request().method() === 'POST' && r.status() === 201),
      createDialog.getByRole('button', { name: /salvar categoria/i }).click(),
    ]);
    await expect(page.getByText(/categoria criada com sucesso/i)).toBeVisible();
    await expect(createDialog).toBeHidden();

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Ativa');

    // Edit.
    await row.getByRole('button', { name: /editar/i }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toContainText(/editar categoria/i);
    await editDialog.getByLabel('Nome *').fill(renamed);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/categories/') && r.request().method() === 'PATCH' && r.status() === 200),
      editDialog.getByRole('button', { name: /salvar categoria/i }).click(),
    ]);
    await expect(page.getByText(/categoria atualizada com sucesso/i)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: renamed })).toBeVisible();
  });

  test('surfaces the rejection when deactivating the only active category', async ({ page }) => {
    const name = `Única ${RUN}`;
    await signIn(page, await createAdmin());
    await page.goto('/admin/categories');
    await stillAnimations(page);

    const headerAction = page.locator('#admin-header-action');
    await expectHydrated(headerAction);
    await headerAction.click();
    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel('Nome *').fill(name);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/admin/categories') && r.request().method() === 'POST' && r.status() === 201),
      createDialog.getByRole('button', { name: /salvar categoria/i }).click(),
    ]);
    await expect(createDialog).toBeHidden();

    // e2e workers share one database, and other specs need active categories,
    // so this spec can't make its category the *only* active one for real.
    // The server-side invariant is covered against real Postgres by
    // tests/integration/admin-categories.integration.ts; here the PATCH answers
    // with that route's actual 409 body so the UI's handling is exercised.
    await page.route('**/api/admin/categories/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Não é possível desativar a única categoria ativa. Crie ou ative outra categoria primeiro.',
          code: 'LAST_ACTIVE_CATEGORY',
        }),
      });
    });

    const row = page.getByRole('row').filter({ hasText: name });
    await row.getByRole('button', { name: /desativar/i }).click();
    const deactivateDialog = page.getByRole('dialog');
    await expect(deactivateDialog).toContainText(/desativar categoria/i);
    await deactivateDialog.getByRole('button', { name: /confirmar/i }).click();

    await expect(page.getByText(/não é possível desativar a única categoria ativa/i)).toBeVisible();
    await expect(row).toContainText('Ativa');
  });
});
