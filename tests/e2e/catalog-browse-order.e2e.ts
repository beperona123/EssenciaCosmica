import crypto from "crypto";
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { db } from "../../src/prisma/db";
import { invalidateCatalogServerFree } from "../../src/lib/cache/catalogCache";
import {
  abacatePayWebhookPost,
  mockChargeIdFor,
  payMockCharge,
} from "../abacatepayWebhookEvent";
import { testCategoryId } from "./category-fixture";
import {
  registerCustomer,
  seedAddress,
  seedShippingRule,
  placeOrder,
} from "./buyer-fixtures";

// One tagged run of seed data per spec file, so parallel e2e suites don't collide.
const RUN = crypto.randomUUID().slice(0, 8);
const WEBHOOK_SECRET =
  process.env.ABACATEPAY_WEBHOOK_SECRET ?? "test-abacatepay-webhook-secret";

const names = {
  alfa: `Óleo Alfa ${RUN}`,
  beta: `Óleo Beta ${RUN}`,
  gama: `Óleo Gama ${RUN}`, // sold out, the best seller
};

async function seedProduct(name: string, soldOut = false): Promise<string> {
  const productId = crypto.randomUUID();
  await db.orm.public.Product.create({
    id: productId,
    slug: `slug-${productId}`,
    name,
    categoryId: await testCategoryId("Óleo"),
    tarotCard: "A Estrela",
    description: "Item de teste de ordem",
    ingredients: "Óleos essenciais",
    volume: "10ml",
    netWeight: "9g",
    ritualGuidance: "Aplique suavemente.",
    aromaNotesJson: [{ name: "Lavanda", description: "Calmante" }],
    ritualPrePhrase: "Antes de aplicar,",
    ritualPhrase: "respire fundo.",
    ritualComplementaryText: "Que seja.",
    precautions: "Uso externo.",
    compositionInci: "Lavandula oil",
    price: 0,
    stock: 10,
    updatedAt: new Date(),
  });
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId,
    totalQuantity: 10,
    availableQuantity: soldOut ? 0 : 10,
    preSalePrice: null,
    regularPrice: "100.00",
    status: soldOut ? "SOLD_OUT" : "ACTIVE",
    launchDate: null,
  });
  await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=600&q=80",
    mediaType: "CATALOG_PHOTO",
    displayOrder: 1,
  });
  return productId;
}

/** A delivered order of `quantity` units, i.e. history that already counts as sold. */
async function seedPaidSale(
  userId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  const orderId = crypto.randomUUID();
  await db.orm.public.Order.create({
    id: orderId,
    userId,
    status: "DELIVERED",
    subtotal: "100.00",
    shipping: "12.00",
    discount: "0",
    total: "112.00",
    updatedAt: new Date(),
  });
  await db.orm.public.OrderItem.create({
    id: crypto.randomUUID(),
    orderId,
    productId,
    quantity,
    price: "100.00",
  });
  await db.orm.public.OrderStatusHistory.create({
    id: crypto.randomUUID(),
    orderId,
    status: "DELIVERED",
  });
}

/** The RUN-tagged product names in the order a visitor sees them (the name links; image links carry no text). */
async function listedNames(page: Page): Promise<string[]> {
  const headings = page
    .locator('a[href^="/produtos/"]')
    .filter({ hasText: RUN, visible: true });
  await expect(headings.first()).toBeVisible();
  return (await headings.allTextContents()).map((t) => t.trim());
}

test.afterAll(async () => {
  const rows = await db.orm.public.Product.where((p) =>
    p.name.ilike(`%${RUN}%`),
  ).all();
  for (const p of rows) {
    await db.orm.public.OrderItem.where({ productId: p.id })
      .delete()
      .catch(() => {});
    await db.orm.public.ProductMedia.where({ productId: p.id })
      .delete()
      .catch(() => {});
    await db.orm.public.Batch.where({ productId: p.id })
      .delete()
      .catch(() => {});
    await db.orm.public.Product.where({ id: p.id })
      .delete()
      .catch(() => {});
  }
  await invalidateCatalogServerFree();
});

test.describe("Catalog browse order and search", () => {
  test("lists available products by units sold, unavailable last, search finds accents, and a paid order reorders it for every tab", async ({
    page,
    browser,
  }) => {
    // Seeded beta first, then alfa, then gama: the old newest-first order would be gama, alfa, beta.
    const beta = await seedProduct(names.beta);
    await new Promise((r) => setTimeout(r, 25));
    const alfa = await seedProduct(names.alfa);
    await new Promise((r) => setTimeout(r, 25));
    const gama = await seedProduct(names.gama, true);

    const buyerEmail = `buyer-order-e2e-${RUN}@test.com`;
    const { userId } = await registerCustomer(
      page,
      buyerEmail,
      `Comprador ${RUN}`,
    );
    await seedPaidSale(userId, beta, 3);
    await seedPaidSale(userId, alfa, 1);
    await seedPaidSale(userId, gama, 9); // sold out but the best seller
    await invalidateCatalogServerFree([alfa, beta, gama]);

    // Two tabs (separate contexts) each get the right order on load.
    const tabA = await (await browser.newContext()).newPage();
    const tabB = await (await browser.newContext()).newPage();
    for (const tab of [tabA, tabB]) {
      // Specs run in parallel and share the cache: another spec's request can store a listing read
      // before these rows existed, stamped after our invalidation. Invalidate again per attempt;
      // this step checks the order, not freshness (the paid-order step below stays strict).
      await expect(async () => {
        await invalidateCatalogServerFree([alfa, beta, gama]);
        await tab.goto("/produtos");
        expect(await listedNames(tab)).toEqual([
          names.beta,
          names.alfa,
          names.gama,
        ]);
      }).toPass({ timeout: 45_000 });
    }
    // No sales figure is shown on the cards.
    await expect(tabA.getByText(/vendid|sold/i)).toHaveCount(0);

    // Search: "oleo" (no accent) finds "Óleo", still available-first.
    const input = tabA.getByPlaceholder(/Pesquisar produtos/i);
    await input.fill(`oleo ${RUN}`);
    await input.press("Enter");
    await expect
      .poll(() => listedNames(tabA))
      .toEqual([names.beta, names.alfa, names.gama]);
    await input.fill(`ALFA ${RUN}`);
    await input.press("Enter");
    await expect.poll(() => listedNames(tabA)).toEqual([names.alfa]);
    await input.fill("");
    await expect
      .poll(() => listedNames(tabA))
      .toEqual([names.beta, names.alfa, names.gama]);

    // A paid order for alfa (5 units) moves it above beta, for every visitor, on the next load.
    const addressId = await seedAddress(userId);
    await seedShippingRule();
    const { id: orderId } = await placeOrder(page, addressId, alfa, 5);
    const unpaid = await tabB.goto("/produtos");
    expect(unpaid?.status()).toBe(200);
    await expect
      .poll(() => listedNames(tabB))
      .toEqual([names.beta, names.alfa, names.gama]); // awaiting payment does not count

    // The PIX charge the buyer would have generated at checkout; the mock marks it paid, then the signed webhook arrives.
    await db.orm.public.Order.where({ id: orderId }).update({
      pixChargeId: mockChargeIdFor(orderId),
    });
    await payMockCharge(orderId);
    const paid = await page.request.post(
      ...abacatePayWebhookPost(orderId, WEBHOOK_SECRET),
    );
    expect(paid.status()).toBe(200);

    for (const tab of [tabA, tabB]) {
      await tab.goto("/produtos");
      await expect
        .poll(() => listedNames(tab))
        .toEqual([names.alfa, names.beta, names.gama]);
    }
    await tabA.context().close();
    await tabB.context().close();
  });
});
