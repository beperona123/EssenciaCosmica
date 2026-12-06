import crypto from "crypto";
import { test, expect } from "./fixtures";
import { db } from "../../src/prisma/db";
import { testCategoryId } from "./category-fixture";
import { invalidateCatalogServerFree } from "../../src/lib/cache/catalogCache";

/**
 * home-featured-product-hero H1/H2 + home-hero: "Adquirir Desejo" opens the
 * featured product's slug URL (`/produtos/desejo`), and the hero's remaining
 * units match that page.
 */
const FEATURED_SLUG = "desejo";

/** Find-or-create: the slug is unique and the scenario below retries, so a second seed must not collide. */
async function seedAvailableProduct(name: string): Promise<string> {
  const existing = await db.orm.public.Product.where({ slug: FEATURED_SLUG }).first();
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await db.orm.public.Product.create({
    id,
    slug: FEATURED_SLUG,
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
  // The featured product is shared state: other specs seed and delete products in parallel, and the hero
  // reads the cached catalog (tag-refresh throttle), so a pass is one clean run of the whole scenario.
  await expect(async () => {
    // Seeded inside the retry: a parallel spec may have deleted the product between attempts.
    await seedAvailableProduct(`Desejo ${crypto.randomUUID().slice(0, 6)}`);
    await page.goto("/");
    // The closing section repeats "Adquirir Desejo" once the below-the-fold stream lands; the hero's comes first.
    const cta = page.getByRole("link", { name: "Adquirir Desejo" }).first();
    await expect(cta).toBeVisible({ timeout: 5000 });
    const href = await cta.getAttribute("href");
    expect(href).toBe(`/produtos/${FEATURED_SLUG}`);

    // Streaming SSR parks the resolved CTA in a hidden `<div hidden id="S:…">` at the end of <body> until
    // React swaps it in; under load both copies exist for a moment. Read the one placed in <main>.
    const heroStock = page.getByRole("main").getByTestId("hero-stock").first();
    await expect(heroStock).toBeVisible({ timeout: 5000 });
    const stockText = await heroStock.textContent();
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

/**
 * fix-header-hidden-railway-css: the home header's controls sit above the hero. In production the
 * header lost its `z-[60]` (Tailwind did not extract a class glued to `${` in a template literal) and
 * the hero copy (z-10) covered the logo, cart and account button: present and "visible", but not on top.
 * So the check is the element a tap at each control's centre actually reaches.
 */
for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test(`the home header controls are on top of the hero (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/");
    const header = page.locator("header");
    const controls = [
      header.getByRole("link", { name: "Essência Cósmica - Página inicial" }),
      header.getByTestId("header-cart-trigger"),
      header.getByTestId("profile-menu-trigger"),
      ...(viewport.width >= 768 ? [header.getByRole("link", { name: "Produtos" })] : []),
    ];
    for (const control of controls) {
      await expect(control).toBeVisible();
      // The intro fades the bar in; once it has settled, a tap at the centre must reach the control.
      await expect
        .poll(() =>
          control.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return hit !== null && el.contains(hit);
          }),
        )
        .toBe(true);
    }
  });
}
