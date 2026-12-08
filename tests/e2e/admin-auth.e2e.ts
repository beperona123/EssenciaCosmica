import crypto from 'crypto';
import { test, expect } from './fixtures';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function createUser(role: 'ADMIN' | 'CUSTOMER') {
  const email = `admin-e2e-${role.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@test.com`;
  const unique = `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11);
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: role === 'ADMIN' ? 'E2E Admin' : 'E2E Customer',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    phone: '11999999999',
    cpf: unique,
    role,
    updatedAt: new Date(),
  });
  return email;
}

test.describe('Admin two-step (MFA) login', () => {
  test('signs an admin in through password then emailed code', async ({ page }) => {
    const email = await createUser('ADMIN');
    await page.goto('/admin/login');

    await expectHydrated(page.locator('#admin-email'));
    await page.locator('#admin-email').fill(email);
    await page.locator('#admin-password').fill(ADMIN_PASSWORD);

    const requestResp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/auth/request-otp') && r.request().method() === 'POST',
    );
    await page.locator('#admin-login-submit').click();
    expect((await requestResp).status()).toBe(200);

    // Step 2 (code) form is now mounted.
    await expect(page.locator('#admin-mfa-code')).toBeVisible();
    await page.locator('#admin-mfa-code').fill(MFA_CODE);

    const verifyResp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/auth/verify-otp') && r.request().method() === 'POST',
    );
    await page.locator('#admin-mfa-submit').click();
    expect((await verifyResp).status()).toBe(200);

    // Session cookies are set and the app leaves the login screen.
    await expect(page).toHaveURL(/\/admin(\/)?$/);
    const cookies = await page.context().cookies();
    expect(cookies.find((c) => c.name === 'adminAccessToken')).toBeTruthy();
    expect(cookies.find((c) => c.name === 'adminRefreshToken')).toBeTruthy();
    expect(cookies.find((c) => c.name === 'accessToken')).toBeFalsy();
    expect(cookies.find((c) => c.name === 'refreshToken')).toBeFalsy();
  });

  test('rejects a wrong password at step one and stays on the password form', async ({ page }) => {
    const email = await createUser('ADMIN');
    await page.goto('/admin/login');

    await expectHydrated(page.locator('#admin-email'));
    await page.locator('#admin-email').fill(email);
    await page.locator('#admin-password').fill('not-the-password');

    const resp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/auth/request-otp') && r.request().method() === 'POST',
    );
    await page.locator('#admin-login-submit').click();
    expect((await resp).status()).toBe(401);

    await expect(page.locator('[data-sonner-toast][data-front="true"]')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(page.locator('#admin-mfa-code')).toHaveCount(0);
  });

  test('rejects a wrong MFA code at step two', async ({ page }) => {
    const email = await createUser('ADMIN');
    await page.goto('/admin/login');

    await expectHydrated(page.locator('#admin-email'));
    await page.locator('#admin-email').fill(email);
    await page.locator('#admin-password').fill(ADMIN_PASSWORD);
    await page.locator('#admin-login-submit').click();

    await expect(page.locator('#admin-mfa-code')).toBeVisible();
    await page.locator('#admin-mfa-code').fill('000000');

    const resp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/auth/verify-otp') && r.request().method() === 'POST',
    );
    await page.locator('#admin-mfa-submit').click();
    expect((await resp).status()).toBe(401);

    await expect(page.locator('[data-sonner-toast][data-front="true"]')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test('rejects non-admin credentials without advancing to the code step', async ({ page }) => {
    const email = await createUser('CUSTOMER');
    await page.goto('/admin/login');

    await expectHydrated(page.locator('#admin-email'));
    await page.locator('#admin-email').fill(email);
    await page.locator('#admin-password').fill(ADMIN_PASSWORD);

    const resp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/auth/request-otp') && r.request().method() === 'POST',
    );
    await page.locator('#admin-login-submit').click();
    expect((await resp).status()).toBe(401);

    await expect(page.locator('[data-sonner-toast][data-front="true"]')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(page.locator('#admin-mfa-code')).toHaveCount(0);
  });

  test('refreshes an expired adminAccessToken on an admin API call and redirects to /admin/login when refresh fails', async ({ page }) => {
    const email = await createUser('ADMIN');
    await page.goto('/admin/login');

    await expectHydrated(page.locator('#admin-email'));
    await page.locator('#admin-email').fill(email);
    await page.locator('#admin-password').fill(ADMIN_PASSWORD);
    await page.locator('#admin-login-submit').click();

    await expect(page.locator('#admin-mfa-code')).toBeVisible();
    await page.locator('#admin-mfa-code').fill(MFA_CODE);
    await page.locator('#admin-mfa-submit').click();
    // Session cookies are set and the app leaves the login screen.
    await expect(page).toHaveURL(/\/admin(\/)?$/);

    await page.goto('/admin/categories');
    await expect(page.getByRole('table')).toBeVisible();

    const novaCategoria = page.getByRole('button', { name: '+ Nova Categoria' });
    await expectHydrated(novaCategoria);
    await novaCategoria.click();
    const categoryName = `Cat Refresh ${Date.now()}`;
    await page.getByPlaceholder('Ex: Óleos essenciais').fill(categoryName);

    // Clear only adminAccessToken right before submitting (simulating 15-minute access token expiry)
    await page.context().clearCookies({ name: 'adminAccessToken' });

    const createCatResp = page.waitForResponse(
      (r) => r.url().includes('/api/admin/categories') && r.request().method() === 'POST' && r.status() === 201,
    );

    await page.getByRole('button', { name: 'Salvar Categoria' }).click();

    expect((await createCatResp).status()).toBe(201);
    await expect(page.getByText(categoryName)).toBeVisible();

    // Now clear all cookies (simulating expired refresh session) and trigger an admin API call
    await page.context().clearCookies();
    await page.getByRole('button', { name: '+ Nova Categoria' }).click();
    await page.getByPlaceholder('Ex: Óleos essenciais').fill(`Cat Expired ${Date.now()}`);
    await page.getByRole('button', { name: 'Salvar Categoria' }).click();

    await expect(page).toHaveURL(/\/admin\/login\?reason=session-expired/);
    await expect(page.getByText('Sua sessão terminou. Entre novamente.')).toBeVisible();
  });
});
