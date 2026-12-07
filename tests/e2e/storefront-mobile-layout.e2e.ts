import crypto from 'crypto';
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { registerCustomer, seedProduct } from './buyer-fixtures';

const RUN = crypto.randomUUID().slice(0, 8);
const PHONES = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
];

const SECTIONS = ['/perfil/dados', '/perfil/pedidos', '/perfil/seguranca', '/perfil/enderecos'];

// The storefront's loading state is an `animate-pulse` skeleton; none left means the data
// landed and the layout is final. Replaces `networkidle`.
async function waitForLoaded(page: Page): Promise<void> {
  await expect(page.locator('main').filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('.animate-pulse, .ec-skeleton')).toHaveCount(0);
}

async function seedShippedOrder(userId: string, productId: string): Promise<string> {
  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: 'SHIPPED',
    subtotal: '80.00',
    shipping: '12.00',
    discount: '0',
    total: '92.00',
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({ id: crypto.randomUUID(), orderId, productId, quantity: 1, price: '80.00' });
  for (const status of ['AWAITING_PAYMENT', 'PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED'] as const) {
    await db.orm.public.OrderStatusHistory.create({ id: crypto.randomUUID(), orderId, status });
  }
  return orderId;
}

test.describe('Storefront mobile layout (storefront-mobile-layout-fixes)', () => {
  for (const phone of PHONES) {
    test(`profile sections and the order page do not scroll sideways at ${phone.width}px`, async ({ page }) => {
      await page.setViewportSize(phone);
      const { userId } = await registerCustomer(page, `mobile-layout-${phone.width}-${RUN}@test.com`, `Cliente Mobile ${phone.width}`);
      const productId = await seedProduct(`Óleo Mobile ${phone.width} ${RUN}`);
      const orderId = await seedShippedOrder(userId, productId);

      const routes = [...SECTIONS, `/perfil/pedidos/${orderId}`];
      for (const route of routes) {
        await page.goto(route);
        await waitForLoaded(page);
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(scrollWidth, `${route} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
      }

      // The order page shows the five stages one under the other (icons share one column).
      const stages = page.getByTestId('order-timeline-step');
      await expect(stages).toHaveCount(5);
      const lefts = await stages.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
      expect(new Set(lefts).size).toBe(1);
      const tops = await stages.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    });

    test(`the personal-data form is centred at ${phone.width}px`, async ({ page }) => {
      await page.setViewportSize(phone);
      await registerCustomer(page, `mobile-center-${phone.width}-${RUN}@test.com`, `Cliente Centro ${phone.width}`);

      await page.goto('/perfil/dados');
      await expect(page.locator('main input').first()).toBeVisible();
      const box = await page.locator('main input').first().boundingBox();
      expect(box).not.toBeNull();
      const left = box!.x;
      const right = phone.width - (box!.x + box!.width);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
    });
  }
});
