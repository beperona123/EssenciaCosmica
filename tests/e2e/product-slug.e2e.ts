import crypto from "crypto";
import { test, expect } from "./fixtures";
import type { APIResponse, Page } from "@playwright/test";
import { redis } from "../../src/lib/redis";
import { db } from "../../src/prisma/db";
import { invalidateCatalogServerFree } from "../../src/lib/cache/catalogCache";
import { testCategoryId } from "./category-fixture";
import { VALID_CPF } from "./buyer-fixtures";
import { gotoUntilConverged } from "./cache-convergence";

/**
 * product-slugs: a product page is addressed by slug, the old id URL still
 * works (308 to the slug), an unknown reference is a real 404, and the catalog
 * card and the cart line land on the slug URL. Concurrent creates with the
 * same name get distinct slugs: proven in tests/integration/admin-products.integration.ts
 * (it needs the admin API, not the browser).
 */
const RUN = crypto.randomUUID().slice(0, 8);
const NAME = `Slug E2E ${RUN}`;
const SLUG = `slug-e2e-${RUN}`;

let productId = "";
let batchId = "";

function cookiesFrom(res: APIResponse) {
  return res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === "set-cookie")
    .map((h) => {
      const c = h.value;
      const [name, value] = c.split(";")[0]!.split("=");
      return {
        name: name!,
        value: value!,
        domain: "localhost",
        path: "/",
        httpOnly: c.includes("HttpOnly"),
        secure: c.includes("Secure"),
      };
    });
}

async function registerCustomer(page: Page, email: string): Promise<void> {
  await redis.set(`register_token:mock-token-${email}`, email, "EX", 1800);
  const res = await page.request.post("/api/auth/register", {
    data: {
      agreeToTerms: true,
      registerToken: `mock-token-${email}`,
      email,
      password: "StrongPassword123!",
      name: `Cliente ${RUN}`,
      phone: "(11) 99999-9999",
      cpf: VALID_CPF,
      address: { cep: "01001-000", street: "Rua X", number: "1", district: "Bairro", city: "Cidade", state: "SP" },
    },
  });
  expect(res.ok()).toBeTruthy();
  await page.context().addCookies(cookiesFrom(res));
}

/** Holds one unit and carries the cartToken cookie, so the cart page keeps the line instead of expiring it. */
async function holdOne(page: Page): Promise<void> {
  const res = await page.request.put("/api/cart/reservations", { data: { batchId, quantity: 1 } });
  expect(res.status()).toBe(200);
  await page.context().addCookies(cookiesFrom(res));
}

function cartStorage(withSlug: boolean): string {
  return JSON.stringify({
    state: {
      items: [
        {
          productId,
          ...(withSlug ? { slug: SLUG } : {}),
          name: NAME,
          category: "Óleo",
          image: "/images/placeholder.png",
          price: 80,
          quantity: 1,
        },
      ],
    },
    version: 0,
  });
}

async function seedCart(page: Page, value: string): Promise<void> {
  await page.addInitScript(
    ([key, v]) => {
      if (window.localStorage.getItem(key as string) === null) window.localStorage.setItem(key as string, v as string);
    },
    ["cart-storage", value],
  );
}

/** Inserts a product straight into Postgres, the way the fixtures of this file do. */
async function createProduct(id: string, slug: string, name: string): Promise<void> {
  await db.orm.public.Product.create({
    id,
    slug,
    name,
    categoryId: await testCategoryId("Óleo"),
    tarotCard: "A Estrela",
    description: "Item de teste de slug",
    ingredients: "Óleos vegetais e essenciais.",
    volume: "10ml",
    netWeight: "9g",
    ritualGuidance: "Aplique respirando fundo.",
    aromaNotesJson: [{ name: "Lavanda", description: "Calmante." }],
    ritualPrePhrase: "Antes de aplicar,",
    ritualPhrase: "respire fundo.",
    ritualComplementaryText: "Que seja.",
    precautions: "Evite contato com os olhos.",
    compositionInci: "Lavandula angustifolia oil",
    price: "80",
    stock: 10,
    updatedAt: new Date(),
  });
}

test.beforeAll(async () => {
  productId = crypto.randomUUID();
  await createProduct(productId, SLUG, NAME);
  batchId = crypto.randomUUID();
  await db.orm.public.Batch.create({
    id: batchId,
    productId,
    totalQuantity: 10,
    availableQuantity: 10,
    preSalePrice: null,
    regularPrice: "80.00",
    status: "ACTIVE",
  });
  await invalidateCatalogServerFree(productId);
});

test.afterAll(async () => {
  await db.orm.public.Batch.where({ id: batchId }).delete().catch(() => {});
  await db.orm.public.Product.where({ id: productId }).delete().catch(() => {});
  await invalidateCatalogServerFree(productId);
});

test.describe("Product slugs", () => {
  test("Scenario: Open by slug - /produtos/<slug> shows the product", async ({ page }) => {
    const res = await page.goto(`/produtos/${SLUG}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByText(NAME).and(page.locator(":visible")).first()).toBeVisible();
  });

  test("Scenario: Legacy id link - the id URL answers 308 to the slug URL and keeps the query", async ({ page }) => {
    const res = await page.request.get(`/produtos/${productId}?ref=email`, { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    const location = new URL(res.headers()["location"]!, "http://localhost");
    expect(location.pathname).toBe(`/produtos/${SLUG}`);
    expect(location.search).toBe("?ref=email");

    await page.goto(`/produtos/${productId}`);
    await expect(page).toHaveURL(new RegExp(`/produtos/${SLUG}$`));
    await expect(page.getByText(NAME).and(page.locator(":visible")).first()).toBeVisible();
  });

  test("Scenario: Unknown reference - a real 404, for a slug and for an id-shaped reference", async ({ page }) => {
    const unknownSlug = await page.request.get(`/produtos/nao-existe-${RUN}`, { maxRedirects: 0 });
    expect(unknownSlug.status()).toBe(404);
    const unknownId = await page.request.get(`/produtos/${crypto.randomUUID()}`, { maxRedirects: 0 });
    expect(unknownId.status()).toBe(404);
  });

  test("Scenario: Catalog card - the card links to the slug URL", async ({ page }) => {
    // The fixture writes out of process: revisit until the server's 3 s tag refresh shows the card.
    await gotoUntilConverged(page, "/produtos", (opts) =>
      expect(page.locator(`a[href="/produtos/${SLUG}"]`).first()).toBeVisible(opts),
    );
    await expect(page.locator(`a[href="/produtos/${productId}"]`)).toHaveCount(0);
  });

  test("Scenario: Catalog card right after a write - a product inserted just after a catalog read still shows up", async ({ page }) => {
    // fix-e2e-product-slug-catalog-card: the server re-reads tag invalidations at most every 3 s,
    // so a catalog read just before the insert keeps the stale list for up to 3 s.
    const lateId = crypto.randomUUID();
    const lateSlug = `${SLUG}-late`;
    expect((await page.request.get("/produtos")).status()).toBe(200);
    await createProduct(lateId, lateSlug, `${NAME} late`);
    try {
      await invalidateCatalogServerFree(lateId);
      await gotoUntilConverged(page, "/produtos", (opts) =>
        expect(page.locator(`a[href="/produtos/${lateSlug}"]`).first()).toBeVisible(opts),
      );
    } finally {
      await db.orm.public.Product.where({ id: lateId }).delete().catch(() => {});
      await invalidateCatalogServerFree(lateId);
    }
  });

  test("Scenario: Cart line - a line with a slug links to the slug URL", async ({ page }) => {
    await registerCustomer(page, `slug-e2e-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`);
    await holdOne(page);
    await seedCart(page, cartStorage(true));
    await page.goto("/carrinho");
    await expect(page.locator(`a[href="/produtos/${SLUG}"]`).first()).toBeVisible();
  });

  test("Scenario: Cart line saved earlier - a line without a slug links by id and lands on the slug URL", async ({ page }) => {
    await registerCustomer(page, `slug-e2e-old-${RUN}-${crypto.randomUUID().slice(0, 8)}@test.com`);
    await holdOne(page);
    await seedCart(page, cartStorage(false));
    await page.goto("/carrinho");
    const legacy = page.locator(`a[href="/produtos/${productId}"]`).first();
    await expect(legacy).toBeVisible();
    // The link is a client TransitionLink: a click before hydration does nothing, so click until it navigates.
    await expect(async () => {
      await legacy.click({ force: true });
      await expect(page).toHaveURL(new RegExp(`/produtos/${SLUG}$`), { timeout: 3000 });
    }).toPass({ timeout: 15000 });
    await expect(page.getByText(NAME).and(page.locator(":visible")).first()).toBeVisible();
  });

  test("Hazard: two tabs on the same slug both render, and renaming the product keeps the slug URL working", async ({
    context,
  }) => {
    const [a, b] = await Promise.all([context.newPage(), context.newPage()]);
    const [ra, rb] = await Promise.all([a.goto(`/produtos/${SLUG}`), b.goto(`/produtos/${SLUG}`)]);
    expect(ra?.status()).toBe(200);
    expect(rb?.status()).toBe(200);

    const renamed = `${NAME} Renomeado`;
    await db.orm.public.Product.where({ id: productId }).update({ name: renamed });
    await invalidateCatalogServerFree(productId);
    try {
      await expect(async () => {
        const res = await a.goto(`/produtos/${SLUG}`);
        expect(res?.status()).toBe(200);
        await expect(a.getByText(renamed).and(a.locator(":visible")).first()).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 15000 });
    } finally {
      await db.orm.public.Product.where({ id: productId }).update({ name: NAME });
      await invalidateCatalogServerFree(productId);
    }
  });
});
