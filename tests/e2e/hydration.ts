import { expect, type Locator } from '@playwright/test';

/**
 * Waits until React has hydrated the element (it carries a `__reactFiber$…` key once React attaches).
 * A click on a client link before that is a plain document navigation: no client loading state,
 * no transition overlay, so tests that assert those states race against hydration under load.
 */
export async function expectHydrated(locator: Locator, timeout = 15000): Promise<void> {
  await expect(locator).toHaveCount(1, { timeout }); // explicit, instead of a strict-mode error hidden in the poll
  await expect(locator).toBeVisible({ timeout });
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactFiber$'))), { timeout })
    .toBe(true);
}
