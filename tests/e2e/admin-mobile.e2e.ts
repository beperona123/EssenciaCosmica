import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { executeRawUnsafe } from './raw-sql';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import { testCategoryId } from './category-fixture';

// admin-mobile-shell-and-lists: the admin on a phone (390x844).
test.use({ viewport: { width: 390, height: 844 } });

const ADMIN_PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';
const RUN = crypto.randomUUID().slice(0, 8);

const LIST_PATHS = [
  '/admin/orders',
  '/admin/products',
  '/admin/categories',
  '/admin/users',
  '/admin/nfe',
  '/admin/promotions',
  '/admin/batches',
  '/admin/packaging',
  '/admin/shipping',
  '/admin/tarefas',
];

let productId: string;
let customerId: string;
let customerName: string;
let orderId: string;
let packagingId: string;

async function createAdmin(): Promise<string> {
  const email = `admin-mobile-e2e-${RUN}-${Math.floor(Math.random() * 1e4)}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'E2E Mobile Admin',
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

// The admin's own loading state is an `animate-pulse` skeleton (AdminTable, detail and config
// pages); none left means the data landed and the layout is final. Replaces `networkidle`.
async function waitForLoaded(page: Page): Promise<void> {
  await expect(page.locator('main').filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('.animate-pulse, .ec-skeleton')).toHaveCount(0);
}

async function stillAnimations(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }',
  });
}

test.beforeAll(async () => {
  productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: `Óleo Mobile ${RUN}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'The Star',
    description: 'Item de teste',
    ingredients: 'Óleos vegetais e essenciais.',
    volume: '10ml',
    netWeight: '9g',
    ritualGuidance: 'Aplique respirando fundo.',
    aromaNotesJson: [{ name: 'Lavanda', description: 'Calmante.' }],
    ritualPrePhrase: 'Antes de aplicar,',
    ritualPhrase: 'respire fundo.',
    ritualComplementaryText: 'Que seja.',
    precautions: 'Evite contato com os olhos.',
    compositionInci: 'Lavandula angustifolia oil',
    price: '50',
    stock: 100,
    updatedAt: new Date(),
  });

  // An inactive packaging renders the green "Ativar" button on /admin/packaging,
  // so the contrast audit always covers the success variant (fix-success-button-contrast).
  packagingId = crypto.randomUUID();
  await db.orm.public.PackagingOption.create({
    id: packagingId,
    name: `Caixa Inativa ${RUN}`,
    innerHeightMm: 50,
    innerWidthMm: 170,
    innerLengthMm: 250,
    maxWeightGrams: 1000,
    isActive: false,
    updatedAt: new Date(),
  });

  customerId = crypto.randomUUID();
  customerName = `Cliente Mobile ${RUN}`;
  await db.orm.public.User.create({
    id: customerId,
    email: `c-${customerId}@test.com`,
    name: customerName,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'CUSTOMER',
    updatedAt: new Date(),
  });

  orderId = crypto.randomUUID();
  const createdAt = new Date('2026-02-01T10:00:00Z');
  await db.orm.public.Order.create({
    id: orderId,
    userId: customerId,
    status: 'AWAITING_PAYMENT',
    subtotal: '100',
    shipping: '20',
    discount: '0.00',
    total: '120.00',
    createdAt,
    updatedAt: createdAt,
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity: 2,
    price: '50',
  });
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId,
    status: 'AWAITING_PAYMENT',
    createdAt,
  });
});

test.afterAll(async () => {
  await executeRawUnsafe(`DELETE FROM "OrderStatusHistory" WHERE "orderId" = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "OrderItem" WHERE "orderId" = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "Order" WHERE id = '${orderId}';`);
  await executeRawUnsafe(`DELETE FROM "Product" WHERE id = '${productId}';`);
  await executeRawUnsafe(`DELETE FROM "User" WHERE id = '${customerId}';`);
  await executeRawUnsafe(`DELETE FROM "PackagingOption" WHERE id = '${packagingId}';`);
});

test.describe('Admin on a phone (390x844)', () => {
  test('opens the drawer, goes to orders and opens an order through its card', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto('/admin');
    await stillAnimations(page);

    // The fixed desktop column is gone; the menu button replaces it.
    await expect(page.getByRole('navigation', { name: 'admin sidebar' })).toBeHidden();
    await expect(page.locator('footer')).toHaveCount(0);

    await page.getByRole('button', { name: 'Abrir menu' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Sair do painel administrativo' })).toBeInViewport();

    await drawer.getByRole('link', { name: 'Pedidos' }).click();
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const card = page.getByRole('link', { name: new RegExp(orderId) });
    await expect(card).toBeVisible();
    await expect(card).toContainText(customerName);
    await expect(page.getByRole('table')).toHaveCount(0);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${orderId}$`));
  });

  test('has no horizontal scroll on any list page', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);

    for (const path of LIST_PATHS) {
      await page.goto(path);
      await waitForLoaded(page);
      await stillAnimations(page);
      // `main` scrolls on its own, so the document alone never shows a clipped list.
      const { page: pageOverflow, main, mainWidth } = await page.evaluate(() => {
        const mains = document.querySelectorAll('main');
        const inner = mains[mains.length - 1];
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          main: inner.scrollWidth - inner.clientWidth,
          mainWidth: inner.clientWidth,
        };
      });
      expect(pageOverflow, `${path}: page overflows by ${pageOverflow}px`).toBeLessThanOrEqual(0);
      expect(main, `${path}: content overflows by ${main}px`).toBeLessThanOrEqual(0);
      expect(mainWidth, `${path}: content is only ${mainWidth}px wide`).toBeGreaterThanOrEqual(380);
    }
  });
});

// admin-mobile-detail-and-forms 2.2 (MA-12/13/14): an audit of the admin's detail pages and forms
// in a real browser at 390x844: nothing under 44 px to tap, no text under 14 px (badges keep
// 12 px), contrast AA, and no sideways scroll.
const AUDIT_PATHS = (): string[] => [
  '/admin',
  '/admin/orders',
  '/admin/products',
  '/admin/promotions',
  '/admin/batches',
  '/admin/packaging',
  `/admin/orders/${orderId}`,
  `/admin/products/${productId}`,
  '/admin/products/new',
  '/admin/promotions/new',
  '/admin/batches/new',
  '/admin/packaging/new',
  '/admin/config',
];

interface AuditFindings {
  small: string[];
  tiny: string[];
  overflow: number;
}

/** Measured in the page: visible controls under 44 px and visible text under 14 px (badges and SVG excluded). */
async function measure(page: Page): Promise<AuditFindings> {
  return page.evaluate(() => {
    const label = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const small: string[] = [];
    const controls = document.querySelectorAll(
      'button, [role="button"], [role="combobox"], select, textarea, nav a, a[class*="block"], a[class*="flex"], input:not([type="checkbox"], [type="radio"], [type="file"], [type="hidden"])',
    );
    controls.forEach((el) => {
      if (!visible(el) || el.closest('[data-nextjs-dialog-overlay], nextjs-portal')) return;
      const r = el.getBoundingClientRect();
      let hitHeight = r.height;
      let hitWidth = r.width;
      if (el.matches('[role="checkbox"], [role="radio"], [role="switch"]')) {
        const after = getComputedStyle(el, '::after');
        if (after.content && after.content !== 'none') {
          hitHeight -= Math.min(0, parseFloat(after.top) || 0) + Math.min(0, parseFloat(after.bottom) || 0);
          hitWidth -= Math.min(0, parseFloat(after.left) || 0) + Math.min(0, parseFloat(after.right) || 0);
        }
      }
      if (hitHeight < 43.5) small.push(`${label(el)} is ${Math.round(hitHeight)}px tall`);
      if (el.matches('button:has(> svg:only-child)') && hitWidth < 43.5) small.push(`${label(el)} is ${Math.round(hitWidth)}px wide`);
    });
    const tiny: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || !(node.textContent ?? '').trim()) continue;
      if (el.closest('svg, script, style, noscript, [data-badge], .sr-only, nextjs-portal, #recharts_measurement_span')) continue;
      if (!visible(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 13.99) tiny.push(`${label(el)} is ${size}px`);
    }
    const main = document.querySelectorAll('main');
    const inner = main[main.length - 1];
    return {
      small: [...new Set(small)],
      tiny: [...new Set(tiny)],
      overflow: Math.max(
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
        inner ? inner.scrollWidth - inner.clientWidth : 0,
      ),
    };
  });
}

test.describe('Admin audit on a phone (390x844)', () => {
  test('detail pages and forms: 44 px targets, 14 px text, AA contrast, no sideways scroll', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    for (const path of AUDIT_PATHS()) {
      await page.goto(path);
      await waitForLoaded(page);
      await stillAnimations(page);

      const found = await measure(page);
      expect.soft(found.small, `${path}: controls under 44 px`).toEqual([]);
      expect.soft(found.tiny, `${path}: text under 14 px`).toEqual([]);
      expect.soft(found.overflow, `${path}: content overflows sideways by ${found.overflow}px`).toBeLessThanOrEqual(0);

      const contrast = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect.soft(
        contrast.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 100)}`)),
        `${path}: contrast below AA`,
      ).toEqual([]);
    }
  });

  test('the product page keeps "Salvar Alterações" and "Adicionar Mídia" in view and the add form saves', async ({ page }) => {
    const email = await createAdmin();
    await signIn(page, email);
    await page.goto(`/admin/products/${productId}`);
    await stillAnimations(page);

    const save = page.getByRole('button', { name: 'Salvar Alterações' });
    await expect(save).toBeInViewport();
    // The action bar stays on screen and never covers the end of the page once scrolled down.
    const bar = page.getByTestId('admin-form-actions').first();
    await expect(bar).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const { barTop, contentBottom } = await page.evaluate(() => {
      const barEl = document.querySelector('[data-testid="admin-form-actions"]');
      const mains = document.querySelectorAll('main');
      const last = mains[mains.length - 1].lastElementChild;
      return {
        barTop: barEl ? barEl.getBoundingClientRect().top : 0,
        contentBottom: last ? last.getBoundingClientRect().bottom : 0,
      };
    });
    expect(contentBottom, 'the last card ends above the action bar').toBeLessThanOrEqual(barTop + 1);

    const add = page.getByRole('button', { name: /Adicionar Mídia/ });
    await add.scrollIntoViewIfNeeded();
    await expect(add).toBeInViewport({ ratio: 1 });
    await add.click();
    await expect(page.getByLabel('URL da mídia')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
