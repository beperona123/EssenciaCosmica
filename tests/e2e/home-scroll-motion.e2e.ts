import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * home-editorial-motion: the premium home's scroll-linked effects follow the page scroll. They broke
 * once without any error: a section with `overflow: hidden` becomes the nearest scroll container of
 * a `view()` timeline, and since that container never scrolls the animation froze in one state.
 */

/** Scrolls `target` so its top sits at `fraction` of the viewport height. */
async function placeTop(page: Page, target: Locator, fraction: number) {
  await target.evaluate((el, f) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top - window.innerHeight * f);
  }, fraction);
}

const opacity = (el: Locator) => el.evaluate((node) => Number(getComputedStyle(node).opacity));
const scale = (el: Locator) =>
  el.evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).a);

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("the manifesto words light up as the page scrolls", async ({ page }) => {
      await page.goto("/");
      const manifesto = page.locator(".ec-manifesto");
      await expect(manifesto).toBeVisible();
      const lastWord = manifesto.locator(".ec-word").last();

      // Just entering from the bottom: the last word is still dim.
      await placeTop(page, manifesto, 0.95);
      await expect.poll(() => opacity(lastWord)).toBeLessThan(0.5);

      // Read through, near the top of the screen: the last word is fully lit.
      await placeTop(page, manifesto, 0.05);
      await expect.poll(() => opacity(lastWord)).toBeGreaterThan(0.95);
    });

    test("the founder photos arrive whole and settle as the page scrolls", async ({ page }) => {
      await page.goto("/");
      const photo = page.getByRole("img", { name: "Juliana Souza" });
      const frame = photo.locator(
        "xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' ec-image-reveal ')][1]",
      );
      await frame.scrollIntoViewIfNeeded();
      const inner = frame.locator(".ec-image-reveal-inner");

      // Entering: the frame is not clipped (no growing mask) and the photo starts slightly zoomed.
      await placeTop(page, frame, 0.9);
      await expect.poll(() => frame.evaluate((el) => getComputedStyle(el).clipPath)).toBe("none");
      await expect.poll(() => inner.evaluate((el) => getComputedStyle(el).clipPath)).toBe("none");
      await expect.poll(() => scale(inner)).toBeGreaterThan(1.03);

      // Halfway up the screen the zoom has settled.
      await placeTop(page, frame, 0.1);
      await expect.poll(() => scale(inner)).toBeLessThan(1.01);
      await expect(photo).toBeVisible();
    });
  });
}
