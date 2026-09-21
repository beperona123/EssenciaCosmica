import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Acessibility Audits', () => {
  test('Cookie Banner A11y', async ({ page }) => {
    // Clear cookies first so banner appears
    await page.context().clearCookies();
    await page.goto('/privacidade');
    
    // Wait for the banner to appear (has a 1s delay)
    await page.waitForTimeout(1500);

    const accessibilityScanResults = await new AxeBuilder({ page }).analyze();
    
    // Log violations to see what's wrong
    if (accessibilityScanResults.violations.length > 0) {
      console.log('Violations in Banner/Privacy page:', JSON.stringify(accessibilityScanResults.violations.map(v => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        nodes: v.nodes.map(n => n.html)
      })), null, 2));
    }

    expect(accessibilityScanResults.violations).toEqual([]);
  });
});
