import crypto from 'crypto';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { db } from '../../src/prisma/db';
import { insertOrder, placeOrder, registerCustomer, seedAddress, seedProduct, seedShippingRule } from './buyer-fixtures';
import { gotoUntilConverged } from './cache-convergence';

/**
 * storefront-accessibility "Storefront pages pass an automated accessibility
 * scan": every storefront and profile page, and the order page in each payment
 * state, scanned with axe for WCAG 2 A/AA (colour contrast included).
 */

const RUN = crypto.randomUUID().slice(0, 8);
const PRODUCT_NAME = `Óleo A11y E2E ${RUN}`;
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Waits for the page's own landmark and for the storefront's fade-in, so axe sees the final colours. */
async function settle(page: Page, landmark: ReturnType<Page['getByText']>) {
  await expect(landmark).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => {
      // The header fades in on its own timer (home: after the hero reveal), outside <main>.
      const roots = [document.querySelector('main'), ...[...document.querySelectorAll('header')].filter((h) => h.checkVisibility())];
      return Math.min(...roots.map((root) => {
        let opacity = 1;
        for (let el: Element | null = root; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
        return opacity;
      }));
    }))
    .toBe(1);
  // …and for every finite entrance animation (framer-motion runs on WAAPI) to finish, so axe
  // never samples a colour mid-fade. Infinite loops (spinners, pulses) are ignored.
  await expect
    .poll(() => page.evaluate(() =>
      document.getAnimations().filter((a) =>
        a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity),
      ).length,
    ))
    .toBe(0);
}

/** Soft, so one run reports every page's violations; each node names its element and, for contrast, the colours. */
async function expectNoViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => ({
    rule: v.id,
    help: v.help,
    nodes: v.nodes.map((n) => {
      const data = n.any[0]?.data as { fgColor?: string; bgColor?: string; contrastRatio?: number } | undefined;
      const colours = data?.contrastRatio ? ` [${data.fgColor} on ${data.bgColor} = ${data.contrastRatio}:1]` : '';
      return `${n.target.join(' ')} ${n.html.slice(0, 160)}${colours}`;
    }),
  }));
  expect.soft(summary, `axe violations on ${label}`).toEqual([]);
}

// Reduced motion: no entrance fades or per-second progress transitions for axe
// to sample mid-way (the storefront honours it via `motion-reduce:` and framer-motion).
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: PRODUCT_NAME }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Accessibility — storefront pages', () => {
  test('cookie banner', async ({ page }) => {
    // Clear cookies first so the banner appears (it shows after ~1s).
    await page.context().clearCookies();
    await page.goto('/privacidade');
    await expect(page.getByRole('region', { name: 'Aviso de cookies' })).toBeVisible();
    await expectNoViolations(page, '/privacidade with the cookie banner');
  });

  test('public pages: home, products, a product, login and sign-up', async ({ page }) => {
    const productId = await seedProduct(PRODUCT_NAME);

    const pages: Array<[string, ReturnType<Page['getByText']>]> = [
      ['/', page.getByRole('main')],
      ['/produtos', page.getByRole('main')],
      [`/produtos/${productId}`, page.getByText(PRODUCT_NAME).filter({ visible: true }).first()],
      ['/login', page.getByRole('heading', { name: 'Entrar' })],
      ['/cadastro', page.getByRole('heading', { name: 'Crie sua conta' })],
    ];
    for (const [path, landmark] of pages) {
      if (path === `/produtos/${productId}`) {
        // Seeded out of process: the server can serve the pre-seed catalog for up to 3 s.
        await gotoUntilConverged(page, path, (opts) => expect(landmark).toBeVisible(opts));
      } else {
        await page.goto(path);
      }
      await settle(page, landmark);
      await expectNoViolations(page, path);
    }
  });
});

test.describe('Accessibility — signed-in buyer pages', () => {
  test.describe.configure({ mode: 'serial' });

  test('cart and every profile section', async ({ page }) => {
    await registerCustomer(page, `a11y-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`, `Cliente ${RUN}`);

    const pages: Array<[string, ReturnType<Page['getByText']>]> = [
      ['/carrinho', page.getByText('Meu Carrinho', { exact: true })],
      ['/perfil/dados', page.getByRole('heading', { name: 'Dados pessoais' })],
      ['/perfil/pedidos', page.getByText('Meu Perfil', { exact: true })],
      ['/perfil/enderecos', page.getByRole('heading', { name: 'Endereços' })],
      ['/perfil/seguranca', page.getByRole('heading', { name: 'Segurança' })],
    ];
    for (const [path, landmark] of pages) {
      await page.goto(path);
      await settle(page, landmark);
      await expectNoViolations(page, path);
    }
  });

  test('order list with pagination, and the order page in each payment state', async ({ page }) => {
    const { userId } = await registerCustomer(page, `a11y-orders-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`, `Cliente ${RUN}`);
    const productId = await seedProduct(PRODUCT_NAME);
    const addressId = await seedAddress(userId);
    await seedShippingRule();

    const awaiting = await placeOrder(page, addressId, productId);
    const paid = await insertOrder(userId, productId, 'DELIVERED');
    const cancelled = await insertOrder(userId, productId, 'CANCELLED', 'O pagamento do pedido não foi confirmado');

    await page.goto('/perfil/pedidos?limit=10');
    await settle(page, page.getByRole('button', { name: 'Próxima' }));
    await expectNoViolations(page, '/perfil/pedidos (with pagination)');

    const states: Array<[string, string]> = [
      [awaiting.id, 'Pedido aguardando pagamento'],
      [paid, 'Pagamento confirmado'],
      [cancelled, 'Pedido cancelado'],
    ];
    for (const [orderId, heading] of states) {
      await page.goto(`/perfil/pedidos/${orderId}`);
      await settle(page, page.getByRole('heading', { name: heading }));
      await expectNoViolations(page, `/perfil/pedidos/<${heading}>`);
    }

    await page.goto(`/perfil/pedidos/${crypto.randomUUID()}`);
    await settle(page, page.getByRole('heading', { name: 'Pedido não encontrado' }));
    await expectNoViolations(page, '/perfil/pedidos/<não encontrado>');
  });
});
