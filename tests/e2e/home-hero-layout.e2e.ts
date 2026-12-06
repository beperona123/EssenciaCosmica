import { test, expect } from "./fixtures";

/**
 * home-hero: on desktop the hero copy sits between the header's torn edge and the bottom of the
 * screen. It used to be bottom-aligned with a fixed type size, so on laptop screens shorter than
 * ~720 px it overflowed upwards and the headline slid under the header paper.
 */
const DESKTOP_VIEWPORTS = [
  { width: 1366, height: 657 },
  { width: 1536, height: 730 },
  { width: 1440, height: 789 },
  { width: 1920, height: 960 },
];

for (const viewport of DESKTOP_VIEWPORTS) {
  test(`hero copy clears the header and fits the screen at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    // Reduced motion shows the hero and the header from the first paint (no paper intro, no rise).
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(viewport);
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();

    const { edge, headingTop, headingBottom } = await heading.evaluate((h1) => {
      const rect = h1.getBoundingClientRect();
      return {
        edge: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-edge-bottom")),
        headingTop: rect.top,
        headingBottom: rect.bottom,
      };
    });
    // The header stays a slim bar on desktop: its paper ends within the top 100 px.
    expect(edge).toBeLessThanOrEqual(100);
    expect(headingTop).toBeGreaterThanOrEqual(edge);
    expect(headingBottom).toBeLessThanOrEqual(viewport.height);
  });
}
