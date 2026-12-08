import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { executeRawUnsafe } from './raw-sql';
import { hashPassword } from '../../src/lib/auth/password';
import { db } from '../../src/prisma/db';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createAdmin(): Promise<string> {
  const email = `admin-tasks-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Tasks Admin',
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

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-tasks-e2e-${RUN}-%';`);
});

test.describe('Admin Tasks', () => {
  test('navigates from the sidebar, lists an open task, resolves it, and it drops from the open view', async ({ page }) => {
    const orderId = crypto.randomUUID();
    await db.orm.public.AdminTask.create({
      id: crypto.randomUUID(),
      type: 'WALLET_LOW_BALANCE',
      status: 'OPEN',
      orderId,
      title: `Saldo insuficiente ${RUN}`,
      detail: 'Saldo: R$ 5,00',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await signIn(page, await createAdmin());
    await page.goto('/admin');
    await page.getByRole('link', { name: 'Tarefas' }).click();
    await expect(page).toHaveURL(/\/admin\/tarefas/);

    const row = page.getByRole('row').filter({ hasText: `Saldo insuficiente ${RUN}` });
    await expect(row).toBeVisible();

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/tasks/') && r.request().method() === 'PATCH' && r.status() === 200),
      row.getByRole('button', { name: 'Resolver' }).click(),
    ]);

    await expect(page.getByText(/tarefa resolvida/i)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: `Saldo insuficiente ${RUN}` })).toHaveCount(0);
  });
});
