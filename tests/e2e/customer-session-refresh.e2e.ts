import crypto from 'crypto';
import { test, expect, CONSENT_COOKIE } from './fixtures';
import { gotoUntilConverged } from './cache-convergence';
import { expectHydrated } from './hydration';
import {
  registerCustomer,
  seedAddress,
  seedProduct,
  seedShippingRule,
  placeOrder,
  BUYER_PASSWORD,
} from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const newEmail = (suffix: string) => `refresh-e2e-${RUN}-${suffix}-${crypto.randomUUID().slice(0, 8)}@test.com`;

// Every test seeds the shared SP ShippingRule row (`seedShippingRule` is a non-atomic upsert).
test.describe.configure({ mode: 'serial' });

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

    await gotoUntilConverged(page, `/produtos/${productId}`, (opts) =>
      expect(page.getByRole('button', { name: 'Comprar agora' })).toBeVisible(opts),
    );
    // Server-rendered: a click before hydration is lost.
    await expectHydrated(page.getByRole('button', { name: 'Comprar agora' }));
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

test.describe('Customer session revoked (both cookies gone) with a pending order in the browser', () => {
  test('lands once on /login with a single-level returnTo, stays there, and sign-in returns to the order page', async ({ page }) => {
    const email = newEmail('revoked');
    const { userId } = await registerCustomer(page, email, `Cliente Revogado ${RUN}`);
    await seedAddress(userId);
    const productId = await seedProduct(`Óleo Revogado ${RUN}`);
    await seedShippingRule();

    // Place the order through the real checkout so the cart store persists it as pending.
    await gotoUntilConverged(page, `/produtos/${productId}`, (opts) =>
      expect(page.getByRole('button', { name: 'Comprar agora' })).toBeVisible(opts),
    );
    // Server-rendered: a click before hydration is lost.
    await expectHydrated(page.getByRole('button', { name: 'Comprar agora' }));
    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);
    const payButton = page.getByRole('button', { name: 'Realizar Pagamento' });
    await expect(payButton).toBeEnabled({ timeout: 15000 });
    await payButton.click();
    await expect(page.getByRole('button', { name: 'Simular pagamento (modo de testes)' })).toBeVisible({ timeout: 15000 });
    const orderPagePath = new URL(page.url()).pathname;

    // Document loads of /login (framenavigated also fires for Next's same-document history updates).
    let loginNavigations = 0;
    page.on('request', (req) => {
      if (req.isNavigationRequest() && req.frame() === page.mainFrame() && new URL(req.url()).pathname === '/login') {
        loginNavigations++;
      }
    });

    // Logout elsewhere: both session cookies are gone.
    await page.context().clearCookies();
    await page.context().addCookies([CONSENT_COOKIE]);

    // Longer than the 4 s Pix poll interval.
    await expect(page).toHaveURL(/\/login\?/, { timeout: 15000 });
    // Intentional negative wait: the redirect must stay put across more than two Pix poll
    // intervals (4 s each); there is no state to wait for when the expected outcome is "nothing changes".
    // eslint-disable-next-line playwright/no-wait-for-timeout -- intentional negative wait, see above
    await page.waitForTimeout(10000);

    const url = new URL(page.url());
    expect(url.pathname).toBe('/login');
    const returnTo = url.searchParams.get('returnTo');
    expect(returnTo).toBe(orderPagePath);
    expect(returnTo).not.toContain('login');
    expect(loginNavigations).toBe(1);

    await page.getByPlaceholder('joao@yahoo.com').fill(email);
    await page.getByPlaceholder('Sua senha').fill(BUYER_PASSWORD);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByTestId('feedback-modal').getByRole('button', { name: 'OK' }).click();

    await expect(page).toHaveURL(new RegExp(`${orderPagePath}$`));
  });
});
