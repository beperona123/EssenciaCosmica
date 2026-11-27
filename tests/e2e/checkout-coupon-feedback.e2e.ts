import crypto from 'crypto';
import { test, expect } from './fixtures';
import { expectHydrated } from './hydration';
import { db } from '../../src/prisma/db';
import { registerCustomer, seedProduct, seedShippingRule } from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);

/** A typed coupon, valid from a R$ 150,00 subtotal. */
async function seedMinimumCoupon(code: string): Promise<void> {
  await db.orm.public.Promotion.create({
    id: crypto.randomUUID(),
    name: `Cupom mínimo ${RUN}`,
    code,
    isAutomatic: false,
    discountType: 'FIXED',
    value: '10',
    targetType: 'CART_TOTAL',
    minimumSubtotal: '150',
    isActive: true,
    updatedAt: new Date(),
  });
}

test.describe('Checkout coupon feedback (checkout-coupon-feedback)', () => {
  test('a coupon below its minimum explains why, applies once met, and is dropped with the reason when items are removed', async ({ page }) => {
    const code = `MIN${RUN}`.toUpperCase();
    await registerCustomer(page, `coupon-fb-${RUN}@test.com`, `Cliente Cupom ${RUN}`);
    await seedShippingRule();
    const productId = await seedProduct(`Óleo Cupom E2E ${RUN}`); // R$ 80,00 each
    await seedMinimumCoupon(code);

    await page.goto(`/produtos/${productId}`);
    // Server-rendered: a click before hydration is lost (see fix-e2e-cart-reservation-flake).
    await expectHydrated(page.getByRole('button', { name: 'Comprar agora' }));
    await page.getByRole('button', { name: 'Comprar agora' }).click();
    await expect(page).toHaveURL(/\/carrinho$/);
    await expect(page.getByRole('button', { name: 'Realizar Pagamento' })).toBeEnabled({ timeout: 15000 });

    // R$ 80,00 < R$ 150,00: the dialog names the condition instead of "inválido".
    const couponInput = page.getByPlaceholder('Cupom de desconto');
    await couponInput.fill(code.toLowerCase());
    await page.getByRole('button', { name: 'Inserir' }).click();
    await expect(page.getByText(`O cupom ${code} vale para compras a partir de R$ 150,00.`)).toBeVisible();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await expect(page.getByText(`Cupom ${code}`, { exact: true })).toHaveCount(0);

    // Two units (R$ 160,00) meet the minimum: the summary shows the code the buyer typed.
    await page.getByRole('button', { name: '+' }).click();
    await expect(page.getByText('R$ 172,00', { exact: true })).toBeVisible({ timeout: 15000 }); // 160 + 12 freight, requoted
    await couponInput.fill(code);
    await page.getByRole('button', { name: 'Inserir' }).click();
    await expect(page.getByText(`Cupom ${code}`, { exact: true })).toBeVisible();

    // Removing a unit drops the subtotal below the minimum: the coupon goes, with the reason.
    await page.getByRole('button', { name: '-' }).click();
    await expect(page.getByText(`O cupom ${code} vale para compras a partir de R$ 150,00.`)).toBeVisible();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await expect(page.getByText(`Cupom ${code}`, { exact: true })).toHaveCount(0);

    // An unknown code keeps the generic message and never opens the dialog.
    await couponInput.fill(`NAOEXISTE${RUN}`);
    await page.getByRole('button', { name: 'Inserir' }).click();
    await expect(page.getByText('Cupom inválido ou expirado.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entendi' })).toHaveCount(0);
  });
});
