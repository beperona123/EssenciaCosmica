import crypto from 'crypto';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import {
  registerCustomer,
  seedAddress,
  seedProduct,
  seedShippingRule,
  placeOrder,
} from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const newEmail = (suffix: string) => `refresh-e2e-${RUN}-${suffix}-${crypto.randomUUID().slice(0, 8)}@test.com`;

test.describe('Customer session API refresh on access token expiry', () => {
  test('Pix "Simular pagamento" on order page succeeds when access token has expired', async ({ page }) => {
    const email = newEmail('pix-simulate');
    const { userId } = await registerCustomer(page, email, `Cliente Pix ${RUN}`);
    const addressId = await seedAddress(userId);
    const productId = await seedProduct(`Óleo Pix Refresh ${RUN}`);
    await seedShippingRule();

    const order = await placeOrder(page, addressId, productId, 1);

    await page.goto(`/perfil/pedidos/${order.id}`);

    const simulateButton = page.getByRole('button', { name: 'Simular pagamento (modo de testes)' });
    await expect(simulateButton).toBeVisible({ timeout: 15000 });

    // Simulate access token expiry by removing accessToken cookie while preserving refreshToken
    const cookies = await page.context().cookies();
    const refreshToken = cookies.find((c) => c.name === 'refreshToken');
    expect(refreshToken).toBeDefined();

    await page.context().clearCookies();
    await page.context().addCookies([refreshToken!, CONSENT_COOKIE]);

    // Click simulate payment
    const simulatePromise = page.waitForResponse((res) => res.url().includes('/pix/simulate') && res.status() === 202);
    await simulateButton.click();

    const simRes = await simulatePromise;
    expect(simRes.status()).toBe(202);

    // Verify no "Autenticação necessária" message is shown
    await expect(page.getByText('Autenticação necessária.')).toHaveCount(0);
  });

  test('Checkout "Realizar Pagamento" succeeds when access token has expired', async ({ page }) => {
    const email = newEmail('checkout-pay');
    const { userId } = await registerCustomer(page, email, `Cliente Checkout ${RUN}`);
    await seedAddress(userId);
    const productId = await seedProduct(`Óleo Checkout Refresh ${RUN}`);
    await seedShippingRule();

    await page.goto(`/produtos/${productId}`);
    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);

    const payButton = page.getByRole('button', { name: 'Realizar Pagamento' });
    await expect(payButton).toBeEnabled({ timeout: 15000 });

    // Simulate access token expiry
    const cookies = await page.context().cookies();
    const refreshToken = cookies.find((c) => c.name === 'refreshToken');
    expect(refreshToken).toBeDefined();

    await page.context().clearCookies();
    await page.context().addCookies([refreshToken!, CONSENT_COOKIE]);

    // Click Realizar Pagamento - should retry transparently and succeed with 201
    const orderPromise = page.waitForResponse((res) => res.url().endsWith('/api/orders') && res.request().method() === 'POST' && res.status() === 201);
    await payButton.click();

    const orderRes = await orderPromise;
    expect(orderRes.status()).toBe(201);

    // Pix panel should be displayed
    const simulateButton = page.getByRole('button', { name: 'Simular pagamento (modo de testes)' });
    await expect(simulateButton).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Autenticação necessária.')).toHaveCount(0);
  });
});
