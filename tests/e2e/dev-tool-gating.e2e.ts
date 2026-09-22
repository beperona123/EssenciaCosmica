import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { executeRawUnsafe } from './raw-sql';
import { hashPassword } from '../../src/lib/auth/password';

/**
 * `harden-storefront-frontend` — `/tarot`, `/tarotconfig` and `/design-editor`
 * are developer tools: a non-admin (signed in or not) gets a 404, an admin gets
 * through. Same treatment `/admin` already has.
 */

const RUN = crypto.randomUUID().slice(0, 8);
// No `-`: the /api/auth/register password policy only allows `@$!%*?&` specials.
const PASSWORD = 'StrongPass123!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const DEV_ROUTES = ['/tarot', '/tarotconfig', '/design-editor'];

function generateValidCPF() {
  const n = () => Math.floor(Math.random() * 9);
  const d = Array.from({ length: 9 }, n);
  let d1 = d.reduce((a, v, i) => a + v * (10 - i), 0);
  d1 = 11 - (d1 % 11); if (d1 >= 10) d1 = 0;
  let d2 = d1 * 2 + d.reduce((a, v, i) => a + v * (11 - i), 0);
  d2 = 11 - (d2 % 11); if (d2 >= 10) d2 = 0;
  return `${d.slice(0, 3).join('')}.${d.slice(3, 6).join('')}.${d.slice(6, 9).join('')}-${d1}${d2}`;
}

async function signInAdmin(page: Page): Promise<void> {
  const email = `devtool-admin-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Dev Tool Admin',
    passwordHash: await hashPassword(PASSWORD),
    phone: '11999999999',
    cpf: generateValidCPF().replace(/\D/g, ''),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await page.goto('/admin/login');
  await page.locator('#admin-email').fill(email);
  await page.locator('#admin-password').fill(PASSWORD);
  await page.locator('#admin-login-submit').click();
  await expect(page.locator('#admin-mfa-code')).toBeVisible();
  await page.locator('#admin-mfa-code').fill(MFA_CODE);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin/auth/verify-otp') && r.status() === 200),
    page.locator('#admin-mfa-submit').click(),
  ]);
}

async function signInCustomer(page: Page, request: import('@playwright/test').APIRequestContext): Promise<void> {
  const email = `devtool-cust-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await redis.set(`register_token:mock-token-${RUN}`, email, 'EX', 1800);
  const res = await request.post('/api/auth/register', {
    data: {
      registerToken: `mock-token-${RUN}`,
      email,
      password: PASSWORD,
      name: 'Dev Tool Customer',
      phone: '(11) 99999-9999',
      cpf: generateValidCPF(),
      address: { cep: '01001-000', street: 'R', number: '1', district: 'B', city: 'C', state: 'SP' },
    },
  });
  expect(res.ok()).toBeTruthy();

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByTestId('feedback-modal')).toHaveAttribute('data-type', 'success');
  await page.getByRole('button', { name: /ok/i }).click();
}

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE '%${RUN}%';`);
});

test.describe('Developer-tool route gating', () => {
  test('unauthenticated → 404 on every dev-tool route', async ({ page }) => {
    for (const route of DEV_ROUTES) {
      const res = await page.goto(route);
      expect(res?.status(), route).toBe(404);
    }
  });

  test('signed-in customer → 404 on every dev-tool route', async ({ page, request }) => {
    await signInCustomer(page, request);
    for (const route of DEV_ROUTES) {
      const res = await page.goto(route);
      expect(res?.status(), route).toBe(404);
    }
  });

  test('signed-in admin → dev-tool routes load', async ({ page }) => {
    await signInAdmin(page);
    for (const route of DEV_ROUTES) {
      const res = await page.goto(route);
      expect(res?.status(), route).toBeLessThan(400);
    }
  });
});
