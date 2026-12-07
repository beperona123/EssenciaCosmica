import crypto from 'crypto';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import { db } from '../../src/prisma/db';
import {
  BUYER_PASSWORD,
  insertOrder,
  placeOrder,
  registerCustomer,
  seedAddress,
  seedProduct,
  seedShippingRule,
} from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const PRODUCT_NAME = `Óleo E2E ${RUN}`;

const newEmail = () => `orders-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`;

test.afterAll(async () => {
  await db.orm.public.Product.where({ name: PRODUCT_NAME }).all().then(async (rows) => {
    for (const p of rows) await db.orm.public.Product.where({ id: p.id }).delete().catch(() => {});
  });
});

test.describe('Orders — place and view', () => {
  test('placing an order with a chosen shipping service shows the quoted total and delivery address in the profile order detail', async ({ page }) => {
    const { userId } = await registerCustomer(page, newEmail(), `Cliente ${RUN}`);
    const addressId = await seedAddress(userId);
    const productId = await seedProduct(PRODUCT_NAME);
    await seedShippingRule();

    // Placed through the same route the checkout UI calls — a real, full
    // order-creation transaction, not a direct DB insert. The seeded product
    // carries no physical dims, so the quote flat-falls-back to the seeded
    // `ShippingRule`'s single option (`serviceId: 0`), the same choice the
    // checkout UI's single-option radio group would submit.
    const order = await placeOrder(page, addressId, productId, 2);

    await page.goto('/perfil/pedidos');
    await expect(page.getByText(`Pedido ${order.id}`)).toBeVisible();
    await expect(page.getByText('Aguardando Pagamento')).toBeVisible();

    await page.getByRole('link', { name: 'Detalhes' }).click();
    await expect(page).toHaveURL(new RegExp(`/perfil/pedidos/${order.id}$`));

    await expect(page.getByText('R$ 172,00').first()).toBeVisible(); // 160 subtotal + 12 quoted freight
    await expect(page.getByText('Rua Teste, 100')).toBeVisible();
    await expect(page.getByText(/Centro - São Paulo, SP/)).toBeVisible();
    await expect(page.getByText('CEP: 01000-000')).toBeVisible();
  });

  test('the order page shows an unpaid order’s Pix payment inline', async ({ page }) => {
    const { userId } = await registerCustomer(page, newEmail(), `Cliente ${RUN}`);
    const addressId = await seedAddress(userId);
    const productId = await seedProduct(PRODUCT_NAME);
    await seedShippingRule();
    const order = await placeOrder(page, addressId, productId);

    await page.goto(`/perfil/pedidos/${order.id}`);
    await expect(page).toHaveURL(new RegExp(`/perfil/pedidos/${order.id}$`));

    await expect(page.getByRole('heading', { name: 'Pedido aguardando pagamento' })).toBeVisible();
    await expect(page.getByAltText('QR Code Pix')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copiar código Pix' })).toBeVisible();
    await expect(page.getByText(/O código vale até \d{2}:\d{2}\. Depois disso, o pedido é cancelado\./)).toBeVisible();
    await expect(page.getByText('R$ 92,00').first()).toBeVisible(); // 80 + 12 quoted freight
  });

  test('a past order in the profile shows every applied promotion summing to the discount total', async ({ page }) => {
    const { userId } = await registerCustomer(page, newEmail(), `Cliente ${RUN}`);
    const productId = await seedProduct(PRODUCT_NAME);

    const orderId = crypto.randomUUID();
    await db.orm.public.Order.create({
      id: orderId,
      userId,
      status: 'DELIVERED',
      subtotal: '160.00',
      shipping: '10.00',
      discount: '15.00',
      total: '155.00',
      updatedAt: new Date(),
    });
    await db.orm.public.OrderItem.create({
      id: crypto.randomUUID(), orderId, productId, quantity: 2, price: '80.00',
    });
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(), orderId, promotionId: null, code: `BEMVINDO${RUN}`,
      name: 'Boas-vindas', discountType: 'PERCENTAGE', value: '10', targetType: 'CART_TOTAL', appliedAmount: '10.00',
    });
    await db.orm.public.OrderPromotion.create({
      id: crypto.randomUUID(), orderId, promotionId: null, code: null,
      name: 'Frete fixo', discountType: 'FIXED', value: '5', targetType: 'CART_TOTAL', appliedAmount: '5.00',
    });
    await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId, status: 'DELIVERED' });

    await page.goto('/perfil/pedidos');
    await page.getByRole('link', { name: 'Detalhes' }).click();

    await expect(page.getByRole('heading', { name: 'Pagamento confirmado' })).toBeVisible();
    await expect(page.getByText('Cupom Boas-vindas')).toBeVisible();
    await expect(page.getByText('Desconto Frete fixo')).toBeVisible();
    await expect(page.getByText('- R$ 10,00')).toBeVisible();
    await expect(page.getByText('- R$ 5,00')).toBeVisible();
    await expect(page.getByText('R$ 155,00').filter({ visible: true })).toBeVisible();
  });
});

test.describe('Order page — items on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every item shows its unit price, quantity and subtotal inside a 390px screen, without sideways scrolling', async ({ page }) => {
    const { userId } = await registerCustomer(page, newEmail(), `Cliente ${RUN}`);
    await seedAddress(userId);
    const productId = await seedProduct(PRODUCT_NAME);

    const orderId = crypto.randomUUID();
    await db.orm.public.Order.create({
      id: orderId, userId, status: 'DELIVERED', subtotal: '160.00', shipping: '10.00', discount: '0', total: '170.00', updatedAt: new Date(),
    });
    await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, quantity: 2, price: '80.00' });
    await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId, status: 'DELIVERED' });

    await page.goto(`/perfil/pedidos/${orderId}`);
    const items = page.getByRole('list', { name: 'Itens do pedido' });
    await expect(items).toBeVisible();
    await expect(items.getByText(PRODUCT_NAME)).toBeVisible();
    await expect(items.getByText('R$ 80,00')).toBeVisible();
    await expect(items.getByText('2x')).toBeVisible();
    const subtotal = items.getByText('R$ 160,00');
    await expect(subtotal).toBeVisible();

    const box = await subtotal.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await expect(page.getByRole('table')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test.describe('Order page — links, login and other accounts', () => {
  test('an order link opened while signed out goes through login and lands on that order', async ({ page }) => {
    const email = newEmail();
    const { userId } = await registerCustomer(page, email, `Cliente ${RUN}`);
    const orderId = await insertOrder(userId, await seedProduct(PRODUCT_NAME), 'DELIVERED');

    // Signed out, as when following the link in an order email.
    await page.context().clearCookies();
    await page.context().addCookies([CONSENT_COOKIE]);
    await page.goto(`/perfil/pedidos/${orderId}`);

    await expect(page).toHaveURL(/\/login\?returnTo=/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(`/perfil/pedidos/${orderId}`);

    const emailInput = page.getByPlaceholder('joao@yahoo.com');
    const passwordInput = page.getByPlaceholder('Sua senha');
    await expect(async () => {
      await emailInput.click();
      await emailInput.fill('');
      await emailInput.pressSequentially(email);
      await passwordInput.click();
      await passwordInput.fill('');
      await passwordInput.pressSequentially(BUYER_PASSWORD);
      await expect(emailInput).toHaveValue(email);
      await expect(passwordInput).toHaveValue(BUYER_PASSWORD);
    }).toPass();
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByTestId('feedback-modal').getByRole('button', { name: 'OK' }).click();

    await expect(page).toHaveURL(new RegExp(`/perfil/pedidos/${orderId}$`));
    await expect(page.getByRole('heading', { name: 'Pagamento confirmado' })).toBeVisible();
  });

  test('another account’s order shows the same not-found page as an id that does not exist', async ({ page, browser }) => {
    const owner = await browser.newContext();
    const ownerPage = await owner.newPage();
    const { userId: ownerId } = await registerCustomer(ownerPage, newEmail(), `Dono ${RUN}`);
    const foreignOrderId = await insertOrder(ownerId, await seedProduct(PRODUCT_NAME), 'DELIVERED');
    await owner.close();

    await registerCustomer(page, newEmail(), `Cliente ${RUN}`);

    await page.goto(`/perfil/pedidos/${foreignOrderId}`);
    await expect(page.getByRole('heading', { name: 'Pedido não encontrado' })).toBeVisible();
    await expect(page.getByText(/pode pertencer a outra conta/)).toBeVisible();
    await expect(page.getByText('Subtotal')).toHaveCount(0);
    const foreignText = await page.getByRole('main').innerText();

    await page.goto(`/perfil/pedidos/${crypto.randomUUID()}`);
    await expect(page.getByRole('heading', { name: 'Pedido não encontrado' })).toBeVisible();
    expect(await page.getByRole('main').innerText()).toBe(foreignText);

    await page.getByRole('link', { name: 'Ver meus pedidos' }).click();
    await expect(page).toHaveURL(/\/perfil\/pedidos$/);
  });

  test('each profile section has its own URL; reload and back/forward keep it', async ({ page }) => {
    await registerCustomer(page, newEmail(), `Cliente ${RUN}`);

    await page.goto('/perfil');
    await expect(page).toHaveURL(/\/perfil\/dados$/);

    await page.getByRole('link', { name: 'Endereços' }).click();
    await expect(page).toHaveURL(/\/perfil\/enderecos$/);
    await expect(page.getByRole('link', { name: 'Endereços' })).toHaveAttribute('aria-current', 'page');

    await page.getByRole('link', { name: 'Meus Pedidos' }).click();
    await expect(page).toHaveURL(/\/perfil\/pedidos$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/perfil\/enderecos$/);
    await expect(page.getByRole('link', { name: 'Endereços' })).toHaveAttribute('aria-current', 'page');

    await page.reload();
    await expect(page.getByRole('link', { name: 'Endereços' })).toHaveAttribute('aria-current', 'page');

    await page.goForward();
    await expect(page).toHaveURL(/\/perfil\/pedidos$/);
  });
});
