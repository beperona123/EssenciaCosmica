import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';
import { VALID_CPF } from './buyer-fixtures';
import { gotoUntilConverged } from './cache-convergence';
import { expectHydrated } from './hydration';

const RUN = crypto.randomUUID().slice(0, 8);
const PRODUCT_NAME = `Reserva E2E ${RUN}`;

function cookiesFrom(res: APIResponse) {
  const setCookies = res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return {
      name: name!,
      value: value!,
      domain: 'localhost',
      path: '/',
      httpOnly: c.includes('HttpOnly'),
      secure: c.includes('Secure'),
    };
  });
}

/** Bottom of the header's torn paper in px: fixed per device (`--header-edge-bottom`, globals.css). */
async function headerEdgeBottom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.height = 'var(--header-edge-bottom)';
    document.body.appendChild(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return height;
  });
}

/**
 * Opens a seeded product's page. The seed is an out-of-process write (`seedBatch` only writes
 * Redis tag timestamps), so the server can serve the pre-seed catalog for up to its 3 s tag
 * refresh throttle; reload until the product renders instead of asserting on the first visit.
 */
async function gotoProduct(page: Page, productId: string): Promise<void> {
  // The buy buttons render at every viewport (the product name has a desktop-only copy that is
  // hidden on small screens) and a not-found page from the stale catalog has none.
  await gotoUntilConverged(page, `/produtos/${productId}`, (opts) =>
    expect(page.getByRole('button', { name: /Adicionar ao carrinho|Comprar agora/ }).first()).toBeVisible(opts),
  );
  // Server-rendered buttons do nothing until React hydrates them: a click before that is lost.
  await expectHydrated(page.getByRole('button', { name: /Adicionar ao carrinho|Comprar agora/ }).first());
}

/**
 * `gotoProduct`, then waits for the reservations read of the page that finally rendered. The
 * listener is registered right before a reload of the converged page, so a response from an
 * earlier (stale) attempt cannot satisfy it.
 */
async function gotoProductAfterHoldsRead(page: Page, productId: string): Promise<void> {
  await gotoProduct(page, productId);
  const holdsRead = page.waitForResponse((r) => r.url().includes('/api/cart/reservations') && r.request().method() === 'GET');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await holdsRead;
  // The reload brings back server HTML, and the header's holds read can resolve before the page hydrates.
  await expectHydrated(page.getByRole('button', { name: /Adicionar ao carrinho|Comprar agora/ }).first());
}

/** Registers a fresh customer through the real API and carries the session cookies into the page. */
async function registerCustomer(page: Page, email: string): Promise<void> {
  const password = 'StrongPassword123!';
  await redis.set(`register_token:mock-token-${email}`, email, 'EX', 1800);
  const res = await page.request.post('/api/auth/register', {
    data: {
      agreeToTerms: true,
      registerToken: `mock-token-${email}`,
      email,
      password,
      name: `Cliente ${RUN}`,
      phone: '(11) 99999-9999',
      cpf: VALID_CPF,
      address: { cep: '01001-000', street: 'Rua X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  expect(res.ok()).toBeTruthy();
  await page.context().addCookies(cookiesFrom(res));
}

async function seedBatch(availableQuantity: number): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name: PRODUCT_NAME,
    categoryId: await testCategoryId('Vela'),
    tarotCard: 'A Lua',
    description: 'Item de teste de reserva',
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
    price: '80',
    stock: availableQuantity,
    updatedAt: new Date(),
  });
  const batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: availableQuantity,
    availableQuantity,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  const { invalidateTagsServerFree, CACHE_TAGS } = await import('../../src/lib/cache/serverFreeInvalidate');
  await invalidateTagsServerFree([CACHE_TAGS.CATALOG, 'products', `product:${productId}`]);
  return { productId, batchId };
}

function cartStorage(productId: string, quantity: number, pendingOrder: { id: string } | null = null, slug?: string) {
  return JSON.stringify({
    state: {
      items: [
        {
          productId,
          ...(slug ? { slug } : {}),
          name: PRODUCT_NAME,
          category: 'Vela',
          image: '/images/placeholder.png',
          price: 80,
          quantity,
        },
      ],
      ...(pendingOrder ? { pendingOrder: { ...pendingOrder, placedAt: new Date().toISOString(), expiresAt: null, lines: [{ productId, quantity }] } } : {}),
    },
    version: 0,
  });
}

/** Seeds the persisted cart before the first page load only; later reloads keep what the app stored. */
async function seedCart(page: Page, value: string): Promise<void> {
  await page.addInitScript(
    ([key, v]) => {
      if (window.localStorage.getItem(key as string) === null) window.localStorage.setItem(key as string, v as string);
    },
    ['cart-storage', value],
  );
}

async function persistedCart(page: Page): Promise<{ items: Array<{ productId: string; quantity: number }>; pendingOrder?: { id: string } | null }> {
  return page.evaluate(() => JSON.parse(window.localStorage.getItem('cart-storage') ?? '{"state":{"items":[]}}').state);
}

/** Holds `quantity` of the batch for this page's cart and carries the cartToken cookie into the browser. */
async function holdFor(page: Page, batchId: string, quantity: number): Promise<string> {
  const res = await page.request.put('/api/cart/reservations', { data: { batchId, quantity } });
  expect(res.status()).toBe(200);
  const cookies = cookiesFrom(res);
  await page.context().addCookies(cookies);
  return cookies.find((c) => c.name === 'cartToken')!.value;
}

/** Makes one live hold run out in `seconds` (the server TTL itself stays 15 minutes for every other test). */
async function shortenHold(batchId: string, cartToken: string, seconds: number): Promise<void> {
  const batchKey = `resv:batch:${batchId}`;
  const value = await redis.hget(batchKey, cartToken);
  const [qty, , userId = ''] = value!.split(':');
  await redis.hset(batchKey, cartToken, `${qty}:${Math.floor(Date.now() / 1000) + seconds}:${userId}`);
  await redis.expire(`resv:hold:${batchId}:${cartToken}`, seconds);
  await redis.expire(`resv:cart:${cartToken}`, seconds);
}

/**
 * Opens the header cart drawer after PublicHeader's entrance settles and waits for
 * RoughDrawer (`role="dialog"`) to finish sliding before interacting with its contents.
 */
async function openHeaderCart(page: Page) {
  const trigger = page.getByTestId('header-cart-trigger');
  await expect(trigger).toBeVisible();
  const header = trigger.locator('xpath=ancestor::header[1]');
  await expect(async () => {
    const settled = await header.evaluate((el) => {
      const style = getComputedStyle(el);
      return style.opacity === '1' && (style.transform === 'none' || style.transform === 'matrix(1, 0, 0, 1, 0, 0)');
    });
    expect(settled).toBe(true);
  }).toPass();

  const drawer = page.getByRole('dialog', { name: 'Meu carrinho' });
  // The header is server-rendered already settled, so a click can land before React hydrates the
  // trigger and do nothing. Click again only while the drawer is still closed (the trigger toggles).
  await expect(async () => {
    if (!(await drawer.isVisible())) await trigger.click();
    await expect(drawer).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  // Settled = no transform, or a pure translation under half a pixel: a spring that stops at its rest
  // delta can leave a sub-pixel offset, which an exact identity match would wait on forever.
  await expect(async () => {
    const transform = await drawer.evaluate((el) => getComputedStyle(el).transform);
    const m = /^matrix\(1, 0, 0, 1, (-?[\d.e-]+), (-?[\d.e-]+)\)$/.exec(transform);
    const settled = transform === 'none' || (!!m && Math.abs(Number(m[1])) < 0.5 && Math.abs(Number(m[2])) < 0.5);
    expect(settled, `drawer transform: ${transform}`).toBe(true);
  }).toPass({ timeout: 15000 });
  return drawer;
}

const EXPIRED_TITLE = 'Infelizmente, o tempo do seu carrinho expirou';
const RETURNED_TITLE = 'Você tinha itens no seu carrinho';

test.afterAll(async () => {
  const rows = await db.orm.public.Product.where({ name: PRODUCT_NAME }).all();
  for (const p of rows) {
    await db.orm.public.Batch.where({ productId: p.id }).all().then((bs) =>
      Promise.all(bs.map((b) => db.orm.public.Batch.where({ id: b.id }).delete().catch(() => {}))),
    );
    await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  }
});

test.describe('Cart stock reservation', () => {
  test('shows the reservation countdown on checkout and in the mini-cart', async ({ page }) => {
    const email = `resv-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(50);

    // Hold stock; carry the minted cartToken cookie into the browser context.
    const res = await page.request.put('/api/cart/reservations', { data: { batchId, quantity: 2 } });
    expect(res.status()).toBe(200);
    expect((await res.json()).granted).toBe(2);
    await page.context().addCookies(cookiesFrom(res));

    // Seed the client cart so the non-empty branch (and the hook's lines) render.
    await seedCart(page, cartStorage(productId, 2));

    await page.goto('/carrinho');
    await expect(page.getByText(PRODUCT_NAME).first()).toBeVisible();
    // Borderless ring at the bottom of the order summary.
    const ring = page.getByTestId('reservation-ring');
    await expect(ring).toBeVisible();
    await expect(ring.getByText('Seus itens estão reservados')).toBeVisible();
    await expect(page.getByTestId('reservation-ring-time')).toHaveText(/^\d{1,2}:\d{2}$/);
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);

    // Freight is shown as the final price, never as an estimate.
    await expect(page.getByText(/Esse é o valor final do frete\./).first()).toBeVisible();
    await expect(page.getByText(/estimad/i)).toHaveCount(0);
    await expect(page.getByText(/pode mudar/i)).toHaveCount(0);

    // Text countdown in the header mini-cart (lightweight public route without WebGL).
    await page.goto('/privacidade');
    const drawer = await openHeaderCart(page);
    await expect(drawer.getByTestId('reservation-countdown').first()).toHaveText(/Seus itens estão reservados por \d{2}:\d{2}/);
  });

  test('active expiry on the home page smoothly opens the cart drawer with calm reassurance and no modal', async ({ page }) => {
    const { productId, batchId } = await seedBatch(50);
    const cartToken = await holdFor(page, batchId, 2);
    await shortenHold(batchId, cartToken, 4);
    await seedCart(page, cartStorage(productId, 2));

    await page.goto('/');
    // Active expiry opens the cart drawer with calm reassurance and "Reservar novamente" button
    await expect(page.getByRole('button', { name: 'Reservar novamente' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('A reserva temporária dos seus itens expirou')).toBeVisible();
    await expect(page.getByText('Prioridade liberada')).toBeVisible();
    // No blocking FeedbackModal
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
  });

  test('desktop cart is a right drawer that starts below the header and closes with the X button', async ({ page }) => {
    const { productId } = await seedBatch(50);
    await seedCart(page, cartStorage(productId, 2));
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/privacidade');
    const drawer = await openHeaderCart(page);
    await expect(drawer).toHaveAttribute('data-placement', 'right');
    await expect(drawer).toHaveAttribute('data-rough-edges', 'left top');
    // Never over the header: its top edge is at or below the header's bottom edge.
    await expect(async () => {
      const edge = await headerEdgeBottom(page);
      const panel = await drawer.boundingBox();
      expect(edge).toBe(100);
      expect(panel!.y).toBeGreaterThanOrEqual(edge + 40 - 1);
      expect(panel!.x + panel!.width).toBeGreaterThanOrEqual(1439);
      expect(panel!.y + panel!.height).toBeGreaterThanOrEqual(899);
    }).toPass();
    await expect(drawer.getByText(PRODUCT_NAME)).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Finalizar Compra' })).toBeVisible();

    await drawer.getByRole('button', { name: 'Fechar carrinho' }).click();
    await expect(drawer).toBeHidden();
  });

  test('mobile cart is a bottom sheet below the header that closes with the X button and on backdrop tap', async ({ page }) => {
    const { productId } = await seedBatch(50);
    await seedCart(page, cartStorage(productId, 2));
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/privacidade');
    const sheet = await openHeaderCart(page);
    await expect(sheet).toHaveAttribute('data-placement', 'bottom');
    await expect(sheet).toHaveAttribute('data-rough-edges', 'top');
    await expect(async () => {
      const edge = await headerEdgeBottom(page);
      const panel = await sheet.boundingBox();
      expect(edge).toBe(121);
      expect(panel!.y).toBeGreaterThanOrEqual(edge + 32 - 1);
      expect(panel!.x).toBeLessThanOrEqual(1);
      expect(panel!.width).toBeGreaterThanOrEqual(389);
    }).toPass();

    const close = sheet.getByRole('button', { name: 'Fechar carrinho' });
    expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(sheet).toBeHidden();

    await openHeaderCart(page);
    await page.getByTestId('rough-drawer-backdrop').click({ position: { x: 195, y: 110 } });
    await expect(sheet).toBeHidden();
  });

  // The header paper has the same height on every screen of a device class (a 1180px-tall tablet used
  // to get a 169px torn edge), so the panel always leaves the same visible gap below it.
  for (const [name, viewport, edge, gap] of [
    ['desktop', { width: 1440, height: 900 }, 100, 40],
    ['desktop, short window', { width: 1440, height: 700 }, 100, 40],
    ['tablet', { width: 820, height: 1180 }, 92, 32],
    ['mobile', { width: 390, height: 844 }, 121, 32],
    ['mobile, tall window', { width: 390, height: 1000 }, 121, 32],
  ] as const) {
    test(`${name}: the cart panel leaves a ${gap}px gap below the header paper`, async ({ page }) => {
      const { productId } = await seedBatch(50);
      await page.setViewportSize(viewport);

      await gotoProduct(page, productId);
      await page.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
      const panel = page.getByRole('dialog', { name: 'Meu carrinho' });
      await expect(panel).toBeVisible();

      await expect(async () => {
        expect(await headerEdgeBottom(page)).toBe(edge);
        const box = await panel.boundingBox();
        expect(box!.y - edge).toBeGreaterThanOrEqual(gap - 1);
        expect(box!.y - edge).toBeLessThanOrEqual(gap + 1);
      }).toPass();
    });
  }

  test('expiry on checkout page (/carrinho) shows non-dismissable dialog until cart is emptied', async ({ page }) => {
    const email = `resv-e2e-exp-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(50);
    const cartToken = await holdFor(page, batchId, 2);
    await shortenHold(batchId, cartToken, 4);
    await seedCart(page, cartStorage(productId, 2));

    await page.goto('/carrinho');
    const dialog = page.getByTestId('feedback-modal');
    await expect(dialog.getByText(EXPIRED_TITLE)).toBeVisible({ timeout: 15000 });
    await expect(dialog.getByText(/Seguramos seus itens por 30 minutos e eles voltaram ao estoque/)).toBeVisible();

    // Not dismissable: no close button, Escape does nothing.
    await expect(dialog.getByRole('button', { name: 'Fechar' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog.getByText(EXPIRED_TITLE)).toBeVisible();

    await dialog.getByRole('button', { name: 'Esvaziar carrinho' }).click();
    await expect(dialog).toBeHidden();
    expect((await persistedCart(page)).items).toEqual([]);
  });

  test('returning to the storefront with an expired cart does not open any modal or cart drawer', async ({ page }) => {
    const { productId } = await seedBatch(50);
    await seedCart(page, cartStorage(productId, 1));

    await page.goto('/privacidade');
    // No modal dialog
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
    await expect(page.getByText(RETURNED_TITLE)).toHaveCount(0);
    // Drawer stays closed
    await expect(page.getByRole('button', { name: 'Reservar novamente' })).toHaveCount(0);

    // Opening the drawer manually shows the calm unreserved state
    const drawer = await openHeaderCart(page);
    await expect(drawer.getByText('A reserva temporária dos seus itens expirou')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Reservar novamente' })).toBeVisible();
  });

  test('empty cart, complete profile, "Comprar agora" leads to /carrinho with countdown and no expiry modal', async ({ page }) => {
    const email = `resv-buy-now-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId } = await seedBatch(50);

    await page.goto('/');
    await gotoProductAfterHoldsRead(page, productId);

    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);
    const ring = page.getByTestId('reservation-ring');
    await expect(ring).toBeVisible();
    await expect(ring.getByText('Seus itens estão reservados')).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
  });

  test('empty cart, incomplete profile, "Comprar agora" routes to /completar-perfil with returnTo and no expiry modal', async ({ page }) => {
    const email = `resv-incomplete-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const password = 'StrongPassword123!';
    await registerCustomer(page, email);
    const user = await db.orm.public.User.where({ email }).first();
    await db.orm.public.Address.where({ userId: user!.id }).delete();
    const loginRes = await page.request.post('/api/auth/login', { data: { email, password } });
    expect(loginRes.ok()).toBeTruthy();
    await page.context().addCookies(cookiesFrom(loginRes));
    const { productId } = await seedBatch(50);

    await page.goto('/');
    await gotoProductAfterHoldsRead(page, productId);

    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/completar-perfil\?returnTo=(%2Fcarrinho|\/carrinho)$/);
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
  });

  test('empty cart, "Adicionar ao carrinho" shows success toast, auto-opens header cart drawer and no expiry modal', async ({ page }) => {
    const { productId } = await seedBatch(50);

    await page.goto('/');
    await gotoProductAfterHoldsRead(page, productId);

    await page.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
    await expect(page.getByText('Produto adicionado ao carrinho!')).toBeVisible();
    // Drawer auto-opens immediately
    await expect(page.getByTestId('reservation-countdown').first()).toHaveText(/Seus itens estão reservados por \d{2}:\d{2}/);
    await expect(page.getByText(/Se o tempo terminar, você não perde o carrinho/)).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
  });

  test('at the per-product limit the add button says why, the toast explains a tap and the line stays at 5', async ({ page }) => {
    // cart-product-limit-feedback: the buyer sees the limit instead of a silent no-op.
    const { productId, batchId } = await seedBatch(50);
    await holdFor(page, batchId, 4);
    await seedCart(page, cartStorage(productId, 4));

    await gotoProduct(page, productId);
    await expect(page.getByRole('button', { name: /Adicionar ao carrinho/ })).toContainText('4 no carrinho');
    await page.getByRole('button', { name: /Adicionar ao carrinho/ }).click();
    await expect(page.getByText('Produto adicionado ao carrinho!')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar carrinho' }).click();
    await expect(page.getByRole('dialog', { name: 'Meu carrinho' })).toBeHidden();

    const atLimit = page.getByRole('button', { name: /Limite atingido/ });
    await expect(atLimit).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'Você chegou no limite de 5 unidades deste produto' })).toBeVisible();

    // A tap on the unavailable button explains itself and sends nothing to the server.
    let sentReservation = false;
    page.on('request', (r) => {
      if (r.url().includes('/api/cart/reservations') && r.method() === 'PUT') sentReservation = true;
    });
    // Playwright treats aria-disabled as not enabled; a real tap on the dimmed button still lands.
    await atLimit.click({ force: true });
    await expect(page.getByText('Não é possível adicionar mais de 5 unidades do mesmo produto')).toBeVisible();
    expect(sentReservation).toBe(false);
    expect((await persistedCart(page)).items).toEqual([expect.objectContaining({ productId, quantity: 5 })]);
  });

  test('two tabs adding the same last unit both end at 5 units', async ({ browser }) => {
    const { productId, batchId } = await seedBatch(50);
    const context = await browser.newContext();
    try {
      const first = await context.newPage();
      await holdFor(first, batchId, 4);
      await seedCart(first, cartStorage(productId, 4));
      const second = await context.newPage();
      await gotoProduct(first, productId);
      await gotoProduct(second, productId);

      await Promise.all([
        first.getByRole('button', { name: /Adicionar ao carrinho/ }).click(),
        second.getByRole('button', { name: /Adicionar ao carrinho/ }).click(),
      ]);
      await expect(first.getByRole('button', { name: /Limite atingido/ })).toBeVisible();
      await expect(second.getByRole('button', { name: /Limite atingido/ })).toBeVisible();
      for (const tab of [first, second]) {
        const lines = (await persistedCart(tab)).items.filter((i) => i.productId === productId);
        expect(lines).toEqual([expect.objectContaining({ quantity: 5 })]);
      }
    } finally {
      await context.close();
    }
  });

  test('buying again right after paying a Pix order leads to /carrinho with countdown and no expiry modal', async ({ page }) => {
    const email = `resv-postpay-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId: p1 } = await seedBatch(50);
    const { productId: p2 } = await seedBatch(50);

    await gotoProduct(page, p1);
    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);

    const payButton = page.getByRole('button', { name: 'Realizar Pagamento' });
    await expect(payButton).toBeEnabled({ timeout: 15000 });
    await payButton.click();

    const simulateButton = page.getByRole('button', { name: 'Simular pagamento (modo de testes)' });
    await expect(simulateButton).toBeVisible({ timeout: 15000 });
    await simulateButton.click();

    await expect(page).toHaveURL(/\/perfil\/pedidos\/[^/]+$/, { timeout: 15000 });
    expect((await persistedCart(page)).items).toEqual([]);

    await page.goto('/');
    await gotoProductAfterHoldsRead(page, p2);

    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);
    const ring = page.getByTestId('reservation-ring');
    await expect(ring).toBeVisible();
    await expect(ring.getByText('Seus itens estão reservados')).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
  });

  test('reserving again on checkout with part of the stock gone lowers the line and lists the change', async ({ page, browser }) => {
    const email = `resv-e2e-partial-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(5);
    const other = await browser.newContext();
    try {
      // Another cart takes 4 of the 5 units while this cart's hold is gone.
      const taken = await other.request.put('/api/cart/reservations', { data: { batchId, quantity: 4 } });
      expect((await taken.json()).granted).toBe(4);
      await seedCart(page, cartStorage(productId, 3));

      await page.goto('/carrinho');
      const dialog = page.getByTestId('feedback-modal');
      await dialog.getByRole('button', { name: 'Reservar novamente' }).click();

      await expect(dialog.getByText('Alguns itens não estão mais disponíveis')).toBeVisible();
      await expect(dialog.getByText(`${PRODUCT_NAME}: você queria 3, restam 1`)).toBeVisible();
      await expect(dialog.getByText('Reservamos o que ainda estava disponível.')).toBeVisible();
      expect((await persistedCart(page)).items.map((i) => i.quantity)).toEqual([1]);

      await dialog.getByRole('button', { name: 'Continuar' }).click();
      await expect(page.getByTestId('feedback-modal')).toBeHidden();
    } finally {
      await other.close();
    }
  });

  test('reserving again from the header cart window with part of the stock gone lowers the line and shows inline notice without modal', async ({ page, browser }) => {
    const { productId, batchId } = await seedBatch(5);
    const other = await browser.newContext();
    try {
      const taken = await other.request.put('/api/cart/reservations', { data: { batchId, quantity: 4 } });
      expect((await taken.json()).granted).toBe(4);
      await seedCart(page, cartStorage(productId, 3));

      await page.goto('/privacidade');
      const drawer = await openHeaderCart(page);
      const reserveAgain = drawer.getByRole('button', { name: 'Reservar novamente' });
      await expect(reserveAgain).toBeVisible();
      await expect(reserveAgain).toBeEnabled();
      await reserveAgain.click();

      await expect(page.getByText('Alguns itens foram ajustados de acordo com o estoque disponível:')).toBeVisible();
      await expect(page.getByText(`${PRODUCT_NAME}: você queria 3, restam 1`)).toBeVisible();
      expect((await persistedCart(page)).items.map((i) => i.quantity)).toEqual([1]);
      await expect(page.getByTestId('feedback-modal')).toHaveCount(0);
    } finally {
      await other.close();
    }
  });

  test('reserving again with everything sold out empties the cart and leads back to the store', async ({ page, browser }) => {
    const email = `resv-e2e-soldout-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(2);
    const other = await browser.newContext();
    try {
      await other.request.put('/api/cart/reservations', { data: { batchId, quantity: 2 } });
      await seedCart(page, cartStorage(productId, 1));

      await page.goto('/carrinho');
      const dialog = page.getByTestId('feedback-modal');
      await dialog.getByRole('button', { name: 'Reservar novamente' }).click();

      await expect(dialog.getByText('Que pena! Os produtos esgotaram')).toBeVisible();
      expect((await persistedCart(page)).items).toEqual([]);
      await dialog.getByRole('button', { name: 'Voltar para a loja' }).click();
      await expect(page).toHaveURL(/\/$/);
    } finally {
      await other.close();
    }
  });

  // checkout-order-handoff: placing an order frees the cart; an expired order no longer
  // blocks a new one, and the cancelled order can be bought again.
  test('"Fechar e pagar depois" frees the cart for a new order once the first expired, and the cancelled order can be bought again', async ({ page }) => {
    const email = `resv-e2e-paylater-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(50);
    await holdFor(page, batchId, 1);
    await seedCart(page, cartStorage(productId, 1));

    await page.goto('/carrinho');
    const pay = page.getByRole('button', { name: 'Realizar Pagamento' });
    await expect(pay).toBeEnabled({ timeout: 15000 });
    await pay.click();
    await page.getByRole('button', { name: 'Fechar e pagar depois' }).click();

    // The order took its line out of the cart at once.
    await expect(page).toHaveURL(/\/perfil\/pedidos\/[^/]+$/);
    const firstOrderId = page.url().split('/').pop()!;
    const afterOrder = await persistedCart(page);
    expect(afterOrder.items).toEqual([]);
    expect(afterOrder.pendingOrder?.id).toBe(firstOrderId);

    // Back to the cart: empty, nothing about an expired reservation, and a
    // notice pointing to the order still awaiting payment.
    await page.goBack();
    await expect(page).toHaveURL(/\/carrinho$/);
    const notice = page.getByTestId('pending-order-notice').first();
    await expect(notice).toContainText('Seu último pedido está esperando por você');
    await expect(notice.getByRole('link', { name: 'Pagar pedido' })).toHaveAttribute('href', `/perfil/pedidos/${firstOrderId}`);
    await expect(page.getByText(EXPIRED_TITLE)).toHaveCount(0);

    // One order awaiting payment per account (fix-one-pending-order-and-buyer-cancel): an
    // order past its Pix deadline no longer blocks. MOCK_ABACATEPAY's deadline is 5s, so wait
    // until the first order shows as cancelled, then place the new one. (The refusal while it
    // still awaits payment is the `409 PENDING_ORDER_EXISTS` integration test.)
    await page.goto(`/perfil/pedidos/${firstOrderId}`);
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Comprar novamente' }).first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });

    await gotoProduct(page, productId);
    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);
    const payAgain = page.getByRole('button', { name: 'Realizar Pagamento' });
    await expect(payAgain).toBeEnabled({ timeout: 15000 });
    await payAgain.click();
    await page.getByRole('button', { name: 'Fechar e pagar depois' }).click();
    await expect(page).toHaveURL(/\/perfil\/pedidos\/[^/]+$/);
    const secondOrderId = page.url().split('/').pop()!;
    expect(secondOrderId).not.toBe(firstOrderId);

    // MOCK_ABACATEPAY's 5s deadline passes: the first order is cancelled and
    // its page offers "Comprar novamente", which reserves its line again.
    await page.goto(`/perfil/pedidos/${firstOrderId}`);
    const buyAgain = page.getByRole('button', { name: 'Comprar novamente' }).first();
    await expect(buyAgain).toBeVisible({ timeout: 30000 });
    await buyAgain.dblclick();
    await expect(page).toHaveURL(/\/carrinho$/, { timeout: 15000 });
    const rebought = await persistedCart(page);
    expect(rebought.items.map((i) => [i.productId, i.quantity])).toEqual([[productId, 1]]);
    await expect(page.getByTestId('reservation-ring').getByText('Seus itens estão reservados')).toBeVisible();
    await expect(page.getByText(EXPIRED_TITLE)).toHaveCount(0);
  });

  test('when the hold lapses server-side, focus brings the expiry dialog instead of re-reserving silently', async ({ page }) => {
    const email = `resv-e2e-lapse-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    await registerCustomer(page, email);
    const { productId, batchId } = await seedBatch(50);
    const cartToken = await holdFor(page, batchId, 1);
    await seedCart(page, cartStorage(productId, 1));

    await page.goto('/carrinho');
    await expect(page.getByTestId('reservation-ring').getByText('Seus itens estão reservados')).toBeVisible();

    // The hold expires (its Redis keys vanish), then the tab regains focus.
    await redis.del(`resv:hold:${batchId}:${cartToken}`, `resv:cart:${cartToken}`);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    const dialog = page.getByTestId('feedback-modal');
    await expect(dialog.getByText(EXPIRED_TITLE)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeDisabled();
    expect(await redis.exists(`resv:hold:${batchId}:${cartToken}`)).toBe(0);

    await dialog.getByRole('button', { name: 'Reservar novamente' }).click();
    await expect(page.getByTestId('feedback-modal')).toBeHidden();
    await expect(page.getByTestId('reservation-ring').getByText('Seus itens estão reservados')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 10000 });
    expect(await redis.exists(`resv:hold:${batchId}:${cartToken}`)).toBe(1);
  });

  test("one cart's hold reduces another cart's available-to-promise", async ({ browser }) => {
    // Scaled to the five-units-per-product ceiling (fix-cart-reservation-hoarding): stock still decides.
    const { batchId } = await seedBatch(5);

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const a = await ctxA.request.put('/api/cart/reservations', { data: { batchId, quantity: 2 } });
      expect(await a.json()).toMatchObject({ granted: 2, shortfall: 0 });

      const b = await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 4 } });
      expect(await b.json()).toMatchObject({ granted: 3, requested: 4, shortfall: 1 });

      // After A releases, B can take the rest.
      await ctxA.request.put('/api/cart/reservations', { data: { batchId, quantity: 0 } });
      await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 0 } });
      const b2 = await ctxB.request.put('/api/cart/reservations', { data: { batchId, quantity: 5 } });
      expect((await b2.json()).granted).toBe(5);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});

// checkout-quote-and-address-guards: payment waits for the quote, and the
// checkout keeps the address the buyer chose (A3, B-03, B-07).
test.describe('Checkout address and quote guards', () => {
  async function typeCep(page: Page, digits: string) {
    const input = page.getByRole('dialog').getByLabel('CEP', { exact: true });
    await input.click();
    await input.pressSequentially(digits, { delay: 40 });
  }

  async function checkoutWithHold(page: Page, label: string) {
    await registerCustomer(page, `quote-guard-${label}-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`);
    const { productId, batchId } = await seedBatch(50);
    const res = await page.request.put('/api/cart/reservations', { data: { batchId, quantity: 1 } });
    expect(res.status()).toBe(200);
    await page.context().addCookies(cookiesFrom(res));
    await seedCart(page, cartStorage(productId, 1));
  }

  test('an address created at checkout is selected and quoted, and stays selected after leaving and coming back', async ({ page }) => {
    await checkoutWithHold(page, 'create');
    await page.goto('/carrinho');
    await expect(page.getByText('Rua X, 1').first()).toBeVisible();

    await page.getByText('Selecionar outro endereço ou adicionar um novo').click();
    await page.getByRole('option', { name: '+ Adicionar novo endereço' }).click();
    await typeCep(page, '01310100');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Cidade', { exact: true })).toHaveValue('São Paulo');
    await dialog.getByLabel('Número', { exact: true }).fill('1000');
    await dialog.getByRole('button', { name: 'Adicionar endereço' }).click();

    await expect(page.getByText('Avenida Paulista, 1000').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 15000 });

    await page.goto('/');
    await page.goto('/carrinho');
    await expect(page.getByText('Avenida Paulista, 1000').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 15000 });
  });

  test('"Realizar Pagamento" stays disabled until the freight quote arrives', async ({ page }) => {
    await checkoutWithHold(page, 'wait');
    let releaseQuote!: () => void;
    const quoteHeld = new Promise<void>((resolve) => {
      releaseQuote = resolve;
    });
    await page.route('**/api/orders/quote', async (route) => {
      await quoteHeld;
      await route.continue();
    });

    await page.goto('/carrinho');
    const pending = page.getByRole('button', { name: 'Calculando frete…' });
    await expect(pending).toBeVisible({ timeout: 15000 });
    await expect(pending).toBeDisabled();
    await pending.click({ force: true });
    await expect(page.getByText(/Invalid input/i)).toHaveCount(0);

    releaseQuote();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 15000 });
  });
});

// storefront-links-and-cards U-18: names and images open the product.
test.describe('Storefront links to the product', () => {
  test('the catalog name and a cart line open the product page', async ({ page }) => {
    // The cart page asks a guest to sign in first.
    await registerCustomer(page, `links-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`);
    const { productId, batchId } = await seedBatch(50);
    // A held line, so the cart page shows no expiry dialog over the list.
    await holdFor(page, batchId, 1);
    // seedCart only writes an empty storage, so it must run before the first page.
    // product-slugs: the card and the cart line link by slug (seedBatch's slug is `slug-<id>`).
    const slug = `slug-${productId}`;
    await seedCart(page, cartStorage(productId, 1, null, slug));
    const nameLink = page.locator(`a[href="/produtos/${slug}"]`).filter({ hasText: PRODUCT_NAME }).first();
    // The cache handler re-reads Redis tag timestamps at most every 3 s, so a listing cached just
    // before `seedBatch` can still be served for a moment: reload until the seeded product shows.
    await expect(async () => {
      await page.goto('/produtos');
      await expect(nameLink).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000, intervals: [1000] });
    await nameLink.click();
    await expect(page).toHaveURL(new RegExp(`/produtos/${slug}$`), { timeout: 15000 });

    await page.goto('/carrinho');
    const lineLink = page.locator(`main a[href="/produtos/${slug}"]`).filter({ hasText: PRODUCT_NAME }).first();
    await expect(lineLink).toBeVisible();
    await lineLink.click();
    await expect(page).toHaveURL(new RegExp(`/produtos/${slug}$`), { timeout: 15000 });
  });
});

