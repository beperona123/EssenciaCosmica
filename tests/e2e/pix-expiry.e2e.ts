import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { APIResponse, Page } from '@playwright/test';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import { testCategoryId } from './category-fixture';

const RUN = crypto.randomUUID().slice(0, 8);

function generateValidCPF() {
  const n = () => Math.floor(Math.random() * 9);
  const n1 = n(), n2 = n(), n3 = n(), n4 = n(), n5 = n(), n6 = n(), n7 = n(), n8 = n(), n9 = n();
  let d1 = n9 * 2 + n8 * 3 + n7 * 4 + n6 * 5 + n5 * 6 + n4 * 7 + n3 * 8 + n2 * 9 + n1 * 10;
  d1 = 11 - (d1 % 11);
  if (d1 >= 10) d1 = 0;
  let d2 = d1 * 2 + n9 * 3 + n8 * 4 + n7 * 5 + n6 * 6 + n5 * 7 + n4 * 8 + n3 * 9 + n2 * 10 + n1 * 11;
  d2 = 11 - (d2 % 11);
  if (d2 >= 10) d2 = 0;
  return `${n1}${n2}${n3}.${n4}${n5}${n6}.${n7}${n8}${n9}-${d1}${d2}`;
}

function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

/** Registers a fresh customer via the real API and returns their session + id. */
async function registerCustomer(page: Page, email: string): Promise<{ userId: string }> {
  const password = 'StrongPassword123!';
  await redis.set(`register_token:mock-token-${email}`, email, 'EX', 1800);
  const res = await page.request.post('/api/auth/register', {
    data: {
      registerToken: `mock-token-${email}`,
      email,
      password,
      name: `Cliente ${RUN}`,
      phone: '(11) 99999-9999',
      cpf: generateValidCPF(),
      address: { cep: '01001-000', street: 'Rua X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  await page.context().addCookies(cookiesFrom(res));

  const user = await db.orm.public.User.where({ email }).first();
  return { userId: user!.id };
}

async function seedProduct(): Promise<{ productId: string; batchId: string }> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    name: `Óleo Pix Expiry E2E ${RUN}`,
    categoryId: await testCategoryId('Óleo'),
    tarotCard: 'A Estrela',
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
    price: '80',
    stock: 100,
    updatedAt: new Date(),
  });
  const batch = await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 50,
    availableQuantity: 50,
    preSalePrice: null,
    regularPrice: '80.00',
    status: 'ACTIVE',
  });
  return { productId, batchId: batch.id };
}

async function seedAddress(userId: string): Promise<string> {
  const address = await db.orm.public.Address.create({
    id: crypto.randomUUID(),
    userId,
    cep: '01000-000',
    street: 'Rua Teste',
    number: '100',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    isMain: true,
  });
  return address.id;
}

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: `Óleo Pix Expiry E2E ${RUN}` }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('PIX payment expiry — auto-cancel', () => {
  test('an unpaid order past its PIX deadline is cancelled, stock is restored, and both the checkout and profile reflect it', async ({ page }) => {
    const email = `pix-expiry-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, email);
    const addressId = await seedAddress(userId);
    const { productId, batchId } = await seedProduct();

    const orderRes = await page.request.post('/api/orders', {
      data: { addressId, couponCodes: [], lines: [{ productId, quantity: 2 }], shippingServiceId: 0 },
    });
    expect(orderRes.status()).toBe(201);
    const { data: order } = await orderRes.json();

    const batchAfterOrder = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batchAfterOrder?.availableQuantity).toBe(48); // 2 held by the order

    await page.goto(`/pedido/${order.id}`);
    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();

    // Charge created (MOCK_ABACATEPAY, 5s TTL from the webServer env) —
    // wait for the QR/code panel before the countdown starts ticking down.
    await expect(page.getByRole('button', { name: 'Copiar código Pix' })).toBeVisible();
    await expect(page.getByText('Pedido aguardando pagamento')).toBeVisible();

    // The mm:ss countdown itself renders and ticks down in a real browser
    // (not just under jest's fake timers — see PixModal.spec.tsx for that).
    await expect(page.getByText(/Expira em 00:0\d/)).toBeVisible();
    const firstReading = await page.getByText(/Expira em 00:0\d/).textContent();
    await expect(page.getByText(/Expira em 00:0\d/)).not.toHaveText(firstReading!, { timeout: 3000 });

    // The progress bar shrinks alongside the text countdown.
    const progressBar = page.getByRole('progressbar', { name: 'Tempo restante para pagamento' });
    const firstValue = Number(await progressBar.getAttribute('aria-valuenow'));
    expect(firstValue).toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await progressBar.getAttribute('aria-valuenow')), { timeout: 3000 })
      .toBeLessThan(firstValue);

    // The client-side countdown reaches zero, triggers the authoritative
    // read, and the server-side reconcile cancels the order.
    const modal = page.getByTestId('feedback-modal');
    await expect(modal.getByRole('heading', { name: 'O tempo para pagar acabou' })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByText('O pedido foi cancelado. Seus itens continuam no carrinho.')).toBeVisible();
    await modal.getByRole('button', { name: 'Fazer novo pedido' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);

    // Direct confirmation the order itself was actually cancelled server-side
    // — not inferred from UI copy or the stock side-effect checked below.
    const cancelledOrder = await db.orm.public.Order.where({ id: order.id }).first();
    expect(cancelledOrder?.status).toBe('CANCELLED');
    expect(cancelledOrder?.cancellationReason).toBe('O pagamento do pedido não foi confirmado');

    // A fresh load of the confirmation page reflects the same resolved state.
    await page.goto(`/pedido/${order.id}`);
    await expect(page.getByRole('heading', { name: 'O pagamento expirou' })).toBeVisible();
    await expect(page.getByText('O pagamento do pedido não foi confirmado')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).not.toBeVisible();

    // Profile — the order list shows it cancelled too.
    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Meus Pedidos' }).click();
    await expect(page.getByText(`Pedido ${order.id}`)).toBeVisible();
    await expect(page.getByText('Cancelado')).toBeVisible();

    // Stock released back to the batch.
    const batchAfterCancel = await db.orm.public.Batch.where({ id: batchId }).first();
    expect(batchAfterCancel?.availableQuantity).toBe(50);
  });

  test('reopening an unpaid order shows the same stored charge; no new charge, no new deadline', async ({ page }) => {
    const email = `pix-reopen-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;
    const { userId } = await registerCustomer(page, email);
    const addressId = await seedAddress(userId);
    const { productId } = await seedProduct();
    const orderRes = await page.request.post('/api/orders', {
      data: { addressId, couponCodes: [], lines: [{ productId, quantity: 1 }], shippingServiceId: 0 },
    });
    const { data: order } = await orderRes.json();

    // A charge already issued for this order, still valid for 10 minutes.
    const deadline = new Date(Date.now() + 10 * 60_000).toISOString();
    const storedQr = 'data:image/png;base64,c3RvcmVkLXFy';
    await db.orm.public.Order.where({ id: order.id }).update({
      pixChargeId: `pix_stored_${RUN}`,
      pixBrCode: `stored-code-${RUN}`,
      pixBrCodeBase64: storedQr,
      paymentExpiresAt: deadline,
    });

    await page.goto(`/pedido/${order.id}`);
    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();
    const modal = page.getByTestId('feedback-modal');
    await expect(modal.getByText('Pedido aguardando pagamento')).toBeVisible();
    await expect(modal.getByAltText('QR Code Pix')).toHaveAttribute('src', storedQr);
    await expect(modal.getByText(/Expira em (09|10):\d{2}/)).toBeVisible();

    // Leave, honestly told until when the code is valid, then reopen.
    await modal.getByRole('button', { name: 'Fechar e pagar depois' }).click();
    await expect(modal.getByText(/O código vale até \d{2}:\d{2}\./)).toBeVisible();
    await modal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(modal).toBeHidden();

    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();
    await expect(modal.getByAltText('QR Code Pix')).toHaveAttribute('src', storedQr);

    const after = await db.orm.public.Order.where({ id: order.id }).first();
    expect(after?.pixChargeId).toBe(`pix_stored_${RUN}`);
    expect(new Date(after!.paymentExpiresAt!).toISOString()).toBe(deadline);
  });
});
