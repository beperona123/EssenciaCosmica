import crypto from 'crypto';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

async function createUser(role: 'ADMIN' | 'CUSTOMER'): Promise<string> {
  const email = `monitoring-e2e-${role.toLowerCase()}-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: role === 'ADMIN' ? 'E2E Monitoring Admin' : 'E2E Monitoring Customer',
    passwordHash: await hashPassword(PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role,
    updatedAt: new Date(),
  });
  return email;
}

async function signInAdmin(page: Page, email: string): Promise<void> {
  await page.goto('/admin/login');
  await expectHydrated(page.locator('#admin-email'));
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(PASSWORD);
  await page.locator('#admin-login-submit').click();
  await expect(page.locator('#admin-mfa-code')).toBeVisible();
  await page.locator('#admin-mfa-code').fill(MFA_CODE);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin/auth/verify-otp') && r.status() === 200),
    page.locator('#admin-mfa-submit').click(),
  ]);
  await expect(page).toHaveURL(/\/admin(\/)?$/);
}

test.describe('Admin monitoring page', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().clearCookies();
    await page.context().addCookies([CONSENT_COOKIE]);
  });

  test('unauthenticated and customer users cannot access /admin/monitoring or sentry-check', async ({ page }) => {
    await page.goto('/admin/monitoring');
    await expect(page).toHaveURL(/\/admin\/login$/);

    const anonApiRes = await page.request.get('/api/admin/monitoring/sentry-check?kind=exception');
    expect(anonApiRes.status()).toBe(401);

    const customerEmail = await createUser('CUSTOMER');
    await page.goto('/login');
    await expect(async () => {
      await page.locator('input[name="email"]').click();
      await page.locator('input[name="email"]').fill('');
      await page.locator('input[name="email"]').pressSequentially(customerEmail);
      await page.locator('input[name="password"]').click();
      await page.locator('input[name="password"]').fill('');
      await page.locator('input[name="password"]').pressSequentially(PASSWORD);
      await expect(page.locator('input[name="email"]')).toHaveValue(customerEmail);
      await expect(page.locator('input[name="password"]')).toHaveValue(PASSWORD);
    }).toPass();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.status() === 200),
      page.getByRole('button', { name: /entrar/i }).click(),
    ]);

    const customerPageRes = await page.goto('/admin/monitoring');
    expect(customerPageRes?.status()).toBe(404);

    const customerApiRes = await page.request.get('/api/admin/monitoring/sentry-check?kind=exception');
    expect([401, 403]).toContain(customerApiRes.status());
  });

  test('authenticated admin navigates to Monitoramento and runs server/browser verification', async ({ page }) => {
    const adminEmail = await createUser('ADMIN');
    await signInAdmin(page, adminEmail);

    await page.getByRole('link', { name: 'Monitoramento' }).click();
    await expect(page).toHaveURL(/\/admin\/monitoring$/);
    await expect(page.getByRole('heading', { name: 'Monitoramento' })).toBeVisible();

    const checkResp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/monitoring/sentry-check?kind=exception') && r.request().method() === 'GET',
    );
    await page.getByRole('button', { name: /testar erro no servidor/i }).click();
    expect((await checkResp).status()).toBe(200);
    await expect(page.getByRole('status').filter({ hasText: /servidor/i })).toBeVisible();

    await page.getByRole('button', { name: /testar erro no navegador/i }).click();
    await expect(page.getByRole('status').filter({ hasText: /navegador/i })).toBeVisible();
  });
});
