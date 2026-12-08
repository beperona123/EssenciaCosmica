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

async function createAdmin(): Promise<string> {
  const email = `admin-config-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Config Admin',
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
  await executeRawUnsafe(`DELETE FROM "User" WHERE email LIKE 'admin-config-e2e-${RUN}-%';`);
});

test.describe('Admin Store Config', () => {
  // Both tests read/write the same StoreConfig singleton row (and assert on
  // it via the storefront footer) — serial mode avoids a race between
  // concurrent workers over that shared row.
  test.describe.configure({ mode: 'serial' });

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
    await page.getByLabel('E-mail de contato', { exact: true }).fill('contato@essenciacosmica.com');
    await page.getByLabel('Serviços padrão').fill('1,2,17');
    await page.getByLabel('URL do WhatsApp').fill('https://wa.me/5511999999999');
    await page.getByLabel('URL do Instagram').fill('https://instagram.com/essenciacosmica');
    // Leaving TikTok blank
    await page.getByLabel('E-mail de Contato Público').fill('oi@lojaessenciacosmica.com.br');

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

    // After setting the config, visit the storefront and check the footer
    await page.goto('/');

    const footerText = page.locator('footer');
    await expect(footerText).toContainText('Essência Cósmica LTDA - CNPJ: 12.345.678/0001-90');

    const whatsapp = page.locator('footer a[href="https://wa.me/5511999999999"]');
    await expect(whatsapp).toBeVisible();
    await expect(whatsapp).toHaveAttribute('target', '_blank');

    // Clicking a real <a target="_blank"> opens a genuine new-tab navigation
    // to that exact URL — the regression this guards against is the icon
    // going through Next's client-side Link/router.push instead, which is wrong
    // for a full external URL and would silently not open WhatsApp at all. Intercept
    // and abort the request rather than letting it hit wa.me's real server
    // (which itself redirects to api.whatsapp.com) — asserting on that live
    // redirect target would be flaky and network-dependent.
    await page.context().route('https://wa.me/**', (route) => route.abort());
    const [popup, whatsappRequest] = await Promise.all([
      page.context().waitForEvent('page'),
      page.context().waitForEvent('request', (req) => req.url().startsWith('https://wa.me/')),
      whatsapp.click(),
    ]);
    expect(whatsappRequest.url()).toBe('https://wa.me/5511999999999');
    await popup.close();

    const instagram = page.locator('footer a[href="https://instagram.com/essenciacosmica"]');
    await expect(instagram).toBeVisible();

    const email = page.locator('footer a[href="mailto:oi@lojaessenciacosmica.com.br"]');
    await expect(email).toBeVisible();

    const links = page.locator('footer a');
    const hrefs = await links.evaluateAll(elements => elements.map(e => e.getAttribute('href')));
    expect(hrefs.some(h => h?.includes('tiktok'))).toBe(false);
  });

  test('Footer omits social icons when config is blank', async ({ page }) => {
    // Sign in and clear fields
    await signIn(page, await createAdmin());
    await page.goto('/admin/config');

    // Make sure we have the required fields to save
    await page.getByLabel('CNPJ').fill('12345678000190');
    await page.getByLabel('Razão Social').fill('Essência Cósmica LTDA');
    await page.getByLabel('CEP do emitente').fill('01001000');
    await page.getByLabel('UF').fill('SP');
    await page.getByLabel('E-mail de contato', { exact: true }).fill('contato@essenciacosmica.com');
    await page.getByLabel('Serviços padrão').fill('1,2,17');
    await page.getByLabel(/CEP de origem \(SuperFrete\)/i).fill('04567000');

    // Clear the social fields
    await page.getByLabel('URL do WhatsApp').fill('');
    await page.getByLabel('URL do Instagram').fill('');
    await page.getByLabel('URL do TikTok').fill('');
    await page.getByLabel('E-mail de Contato Público').fill('');

    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/config') && r.request().method() === 'PATCH' && r.status() === 200,
      ),
      page.getByRole('button', { name: 'Salvar Alterações' }).click(),
    ]);
    
    // Visit storefront
    await page.goto('/');

    const links = page.locator('footer a');
    const hrefs = await links.evaluateAll(elements => elements.map(e => e.getAttribute('href')));
    
    expect(hrefs.some(h => h?.includes('wa.me'))).toBe(false);
    expect(hrefs.some(h => h?.includes('instagram.com'))).toBe(false);
    expect(hrefs.some(h => h?.includes('tiktok.com'))).toBe(false);
    expect(hrefs.some(h => h?.includes('mailto:'))).toBe(false);
  });

  test("Admin changes the store's trade name", async ({ page }) => {
    await signIn(page, await createAdmin());
    await page.goto('/admin/config');

    const newTradeName = `Nova Essência Cósmica ${crypto.randomUUID().slice(0, 6)}`;
    await page.getByLabel('Razão Social').fill(newTradeName);
    await page.getByLabel('CNPJ').fill('12345678000190');
    await page.getByLabel('CEP do emitente').fill('01001000');
    await page.getByLabel('UF').fill('SP');
    await page.getByLabel('E-mail de contato', { exact: true }).fill('contato@essenciacosmica.com');
    await page.getByLabel('Serviços padrão').fill('1,2,17');
    await page.getByLabel(/CEP de origem \(SuperFrete\)/i).fill('04567000');

    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/config') && r.request().method() === 'PATCH' && r.status() === 200,
      ),
      page.getByRole('button', { name: 'Salvar Alterações' }).click(),
    ]);
    await expect(page.getByText(/configurações salvas com sucesso/i)).toBeVisible();

    // Load the home page: the footer shows the new trade name immediately
    await page.goto('/');
    const footer = page.locator('footer');
    await expect(footer).toContainText(`${newTradeName} - CNPJ: 12.345.678/0001-90`);
  });
});

