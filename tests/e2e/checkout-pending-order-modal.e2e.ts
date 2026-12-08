import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import type { Page } from '@playwright/test';
import { registerCustomer, seedAddress, seedProduct, seedShippingRule, placeOrder } from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const MODAL_TITLE = 'Você já tem um pedido aguardando pagamento';

/**
 * The order route retries a serialization failure once; with the three tests creating orders in parallel
 * in one database a second conflict can still surface as a 500, which is setup noise here, not the behavior under test.
 */
async function placeOrderRetrying(page: Page, addressId: string, productId: string): Promise<{ id: string }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await placeOrder(page, addressId, productId, 1);
    } catch (err) {
      if (attempt >= 3) throw err;
    }
  }
}

/** A buyer with an unpaid order (placed through the API, as from another tab) and a new product on the checkout. */
async function buyerWithPendingOrderAtCheckout(page: Page, tag: string) {
  const { userId } = await registerCustomer(page, `pending-modal-${tag}-${RUN}@test.com`, `Cliente ${tag} ${RUN}`);
  await seedShippingRule();
  const pendingProduct = await seedProduct(`Óleo Pendente ${tag} ${RUN}`);
  const nextProduct = await seedProduct(`Óleo Novo ${tag} ${RUN}`);
  const addressId = await seedAddress(userId);
  const order = await placeOrderRetrying(page, addressId, pendingProduct);

  await page.goto(`/produtos/${nextProduct}`);
  // Server-rendered: a click before hydration is lost (see fix-e2e-cart-reservation-flake).
  await expectHydrated(page.getByRole('button', { name: 'Comprar agora' }));
  await page.getByRole('button', { name: 'Comprar agora' }).click();
  await expect(page).toHaveURL(/\/carrinho$/);
  await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 15000 });
  return { order, pendingProduct, nextProduct };
}

test.describe('Checkout with an order awaiting payment (checkout-pending-order-modal)', () => {
  test('a refused submit opens the modal; "Voltar" keeps everything, "Pagar pedido pendente" opens the order', async ({ page }) => {
    const { order } = await buyerWithPendingOrderAtCheckout(page, 'pay');

    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();
    const modal = page.getByRole('dialog', { name: MODAL_TITLE });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(order.id.slice(0, 8).toUpperCase());

    // Escape = "Voltar": the cart and the pending order stay as they were.
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(page).toHaveURL(/\/carrinho$/);
    expect((await (await page.request.get(`/api/orders/${order.id}`)).json()).data.status).toBe('AWAITING_PAYMENT');

    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();
    await page.getByRole('button', { name: 'Pagar pedido pendente' }).dblclick();
    await expect(page).toHaveURL(new RegExp(`/perfil/pedidos/${order.id}$`), { timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Cancelar pedido' })).toBeVisible({ timeout: 15000 });
  });

  test('"Cancelar e juntar ao carrinho" cancels the order and puts its items with the new ones, staying on the checkout', async ({ page }) => {
    const { order } = await buyerWithPendingOrderAtCheckout(page, 'merge');

    await page.getByRole('button', { name: 'Realizar Pagamento' }).click();
    await page.getByRole('button', { name: 'Cancelar e juntar ao carrinho' }).click();
    // The confirmation asks first; nothing is cancelled yet.
    expect((await (await page.request.get(`/api/orders/${order.id}`)).json()).data.status).toBe('AWAITING_PAYMENT');
    await page.getByRole('button', { name: 'Sim, cancelar e juntar' }).dblclick();

    await expect(page.getByRole('dialog', { name: /pedido/i })).toBeHidden({ timeout: 15000 });
    await expect(page).toHaveURL(/\/carrinho$/);
    await expect(page.getByText(/Óleo Pendente merge/).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Óleo Novo merge/).first()).toBeVisible();
    const cancelled = (await (await page.request.get(`/api/orders/${order.id}`)).json()).data;
    expect(cancelled.status).toBe('CANCELLED');
  });

  test('the order page cancels an unpaid order, and a second tab sees the order as cancelled', async ({ page, context }) => {
    const { order } = await buyerWithPendingOrderAtCheckout(page, 'tabs');

    const tabA = await context.newPage();
    // The Pix panel creates a charge on mount (which can answer 409 ORDER_NOT_AWAITING_PAYMENT and
    // trigger `load()` if tab B cancels while POST /pix is still in flight) and polls the order
    // status via GET /api/orders/:id (every 4 s and at the 5 s Pix deadline). Wait for the initial
    // Pix charge to settle, then abort background GET polls until tab A actually submits its own
    // POST /cancel — both poll and expiry check ignore transient GET errors, so tab A stays
    // deterministically stale through opening and confirming the dialog without relying on fake clocks.
    const initialPixCharge = tabA.waitForResponse(
      (res) => res.url().includes(`/api/orders/${order.id}/pix`) && res.request().method() === 'POST',
    );
    await tabA.goto(`/perfil/pedidos/${order.id}`);
    await expect(tabA.getByRole('button', { name: 'Cancelar pedido' })).toBeVisible({ timeout: 15000 });
    await initialPixCharge;
    let allowOrderGet = false;
    await tabA.route(`**/api/orders/${order.id}/cancel`, async (route) => {
      allowOrderGet = true;
      await route.continue();
    });
    await tabA.route(`**/api/orders/${order.id}`, async (route) => {
      if (!allowOrderGet && route.request().method() === 'GET') {
        await route.abort();
        return;
      }
      await route.continue();
    });

    // Tab B cancels first (the idempotent endpoint answers for both).
    const other = await page.request.post(`/api/orders/${order.id}/cancel`);
    expect(other.status()).toBe(200);

    await tabA.getByRole('button', { name: 'Cancelar pedido' }).click();
    await expect(tabA.getByRole('dialog', { name: 'Cancelar este pedido?' })).toBeVisible();
    await tabA.getByRole('button', { name: 'Sim, cancelar pedido' }).dblclick();
    await expect(tabA.getByRole('heading', { name: 'Pedido cancelado' })).toBeVisible({ timeout: 15000 });
    await expect(tabA.getByRole('button', { name: 'Comprar novamente' })).toBeVisible();
    await expect(tabA.getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0);
  });
});
