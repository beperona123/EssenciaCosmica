import crypto from 'crypto';
import { test, expect } from './fixtures';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import type { Page } from '@playwright/test';
import { expectHydrated } from './hydration';

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function createAdmin() {
  const email = `admin-dash-e2e-${Date.now()}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Dash Admin',
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    phone: '11999999999',
    cpf: `${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(-11),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  return email;
}

// Kill CSS animations/transitions so Playwright's actionability checks don't
// wait on `animate-pulse` skeletons or the popover's enter/exit animation.
async function stillAnimations(page: Page) {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

async function signIn(page: Page, email: string) {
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

test.describe('Admin Layout & Dashboard', () => {
  test('the login screen renders without the gated admin shell', async ({ page }) => {
    await page.goto('/admin/login');
    await stillAnimations(page);

    await expect(page.getByRole('navigation', { name: /admin sidebar/i })).toHaveCount(0);
    await expect(page.getByRole('banner', { name: /admin header/i })).toHaveCount(0);
    await expect(page.locator('#admin-email')).toBeVisible();
  });

  test('renders the admin layout shell', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin');
    await stillAnimations(page);

    const sidebar = page.getByRole('navigation', { name: /admin sidebar/i });
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole('link', { name: /dashboard/i })).toBeVisible();
    // admin-layout-legibility AD1: no top bar; each page header carries its title.
    await expect(page.getByRole('banner', { name: /admin header/i })).toHaveCount(0);
    // AD37: no "Segurança" item (there is no admin security page).
    await expect(sidebar.getByRole('link', { name: /segurança/i })).toHaveCount(0);

    // The sidebar lists a single "Produtos" destination and no duplicate
    // "Product Media" entry (both used to link to /admin/products).
    const produtosNav = sidebar.getByRole('link', { name: 'Produtos', exact: true });
    await expect(produtosNav).toHaveCount(1);
    await expect(produtosNav).toHaveAttribute('href', '/admin/products');
    await expect(sidebar.getByRole('link', { name: /product media/i })).toHaveCount(0);
  });

  // admin-layout-legibility AD2: a slow route shows its loading state, not a blank page.
  test('"Novo Produto" shows the loading state before the form', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    // Hold the page itself until after the click: Next 16 prefetches the link's whole `__PAGE__`
    // segment (or the full route), and a cached page navigates with no loading state at all.
    // Only the route tree passes freely, so the loading boundary can still render.
    let releasePrefetch!: () => void;
    const clicked = new Promise<void>((resolve) => { releasePrefetch = resolve; });
    await page.route('**/admin/products/new**', async (route) => {
      const headers = route.request().headers();
      if (headers['next-router-prefetch'] === '1') {
        if (headers['next-router-segment-prefetch'] !== '/_tree') await clicked;
      } else {
        await new Promise((r) => setTimeout(r, 1500));
      }
      await route.continue().catch(() => {});
    });
    await page.goto('/admin/products');
    await stillAnimations(page);
    // A click before hydration is a document navigation, which never renders the client loading state.
    const newProduct = page.getByRole('link', { name: '+ Novo Produto' });
    await expectHydrated(newProduct);
    await newProduct.click();
    releasePrefetch();
    await expect(page.getByRole('status').filter({ hasText: 'Carregando…' })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/products\/new$/, { timeout: 15000 });
  });

  test('zone 1 surfaces the orders-to-ship action card and links to the filtered order list', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin');
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: /ação necessária/i })).toBeVisible();

    const toShip = page.getByRole('link', { name: /pedidos a enviar/i });
    await expect(toShip).toBeVisible();
    await expect(toShip).toHaveAttribute('href', /\/admin\/orders\?status=PAYMENT_APPROVED/);

    await expect(page.getByText(/em produção/i)).toBeVisible();
    // The card itself: an awaiting order in the recent-orders list carries the same label.
    const awaiting = page.locator('a[href="/admin/orders?status=AWAITING_PAYMENT"]');
    await expect(awaiting).toBeVisible();
    await expect(awaiting).toContainText(/aguardando pagamento/i);
  });

  test('zone 2 shows the sales chart and a working calendar range picker', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin');
    await stillAnimations(page);

    await expect(page.getByRole('heading', { name: /desempenho/i })).toBeVisible();
    await expect(page.getByTestId('sales-chart')).toBeVisible();
    await expect(page.getByText(/receita/i).first()).toBeVisible();

    // The calendar range picker opens and picking a day refetches zone 2.
    const trigger = page.getByRole('button', { name: /selecionar período/i });
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(page.getByRole('grid').first()).toBeVisible();

    const dayButton = page.getByRole('button', { name: /\d+ de \w+ de \d{4}/ }).nth(10);
    const [resp] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/admin/dashboard') && r.url().includes('from='),
      ),
      dayButton.click(),
    ]);
    expect(resp.status()).toBe(200);
  });
});
