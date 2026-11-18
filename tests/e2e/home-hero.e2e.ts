import crypto from "crypto";
import { test, expect } from "./fixtures";
import { db } from "../../src/prisma/db";
import { testCategoryId } from "./category-fixture";
import { invalidateCatalogServerFree } from "../../src/lib/cache/catalogCache";

/**
 * home-featured-product-hero H1/H2: "Adquirir Desejo" opens a real product page
 * (it pointed at /produtos/desejo, which never existed), and the hero's
 * remaining units match that page.
 */
async function seedAvailableProduct(name: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: `slug-${id}`,
    name,
    categoryId: await testCategoryId("Óleo"),
    tarotCard: "A Estrela",
    description: "Produto do herói",
    ingredients: "Óleos vegetais e essenciais.",
    volume: "10ml",
    netWeight: "9g",
    ritualGuidance: "Aplique respirando fundo.",
    aromaNotesJson: [{ name: "Rosa", description: "Floral." }],
    ritualPrePhrase: "Antes de aplicar,",
    ritualPhrase: "respire fundo.",
    ritualComplementaryText: "Que seja.",
    precautions: "Evite contato com os olhos.",
    compositionInci: "Rosa damascena oil",
    price: "80",
    stock: 9,
    updatedAt: new Date(),
  });
  await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    productId: id,
    totalQuantity: 9,
    availableQuantity: 9,
    preSalePrice: null,
    regularPrice: "80.00",
    status: "ACTIVE",
  });
  await invalidateCatalogServerFree(id);
  return id;
}

test("the hero CTA opens the featured product and its remaining units match the product page", async ({
  page,
}) => {
  await seedAvailableProduct(`Herói ${crypto.randomUUID().slice(0, 6)}`);

  // The featured product is shared state: other specs seed and delete products in parallel, and the hero
  // reads the cached catalog (tag-refresh throttle), so a pass is one clean run of the whole scenario.
  await expect(async () => {
    await page.goto("/");
    const cta = page.getByRole("link", { name: "Adquirir Desejo" });
    await expect(cta).toBeVisible({ timeout: 5000 });
    const href = await cta.getAttribute("href");
    expect(href).toMatch(/^\/produtos\/[0-9a-f-]{36}$/);

    const stockText = await page.getByTestId("hero-stock").textContent();
    const heroUnits = Number(stockText?.match(/(\d+) frasco/)?.[1]);
    expect(Number.isFinite(heroUnits)).toBe(true);

    // The link is a client TransitionLink: a click before hydration does nothing, so click until it navigates.
    await expect(async () => {
      await cta.click({ force: true });
      await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 3000 });
    }).toPass({ timeout: 12000 });
    await expect(page.getByText(/Produto não encontrado/)).toHaveCount(0, {
      timeout: 3000,
    });
    // The product page can render the units line twice (one copy hidden per breakpoint): assert the visible one.
    await expect(
      page
        .getByText(new RegExp(`Resta[m]? ${heroUnits} unidade`))
        .and(page.locator(":visible"))
        .first(),
    ).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60000 });
});
