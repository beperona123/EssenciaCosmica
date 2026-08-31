import { test, expect } from '@playwright/test';

test.describe('Admin Layout & Dashboard', () => {
  test('should render the admin layout with sidebar and header', async ({ page }) => {
    await page.goto('/admin');
    
    // Check for Sidebar elements
    await expect(page.getByRole('navigation', { name: /admin sidebar/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /dashboard/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /produtos/i })).toBeVisible();

    // Check for Header
    await expect(page.getByRole('banner', { name: /admin header/i })).toBeVisible();
  });

  test('should render the dashboard KPI cards and sales chart', async ({ page }) => {
    await page.goto('/admin');

    // KPI Cards
    await expect(page.getByText(/pedidos aguardando/i)).toBeVisible();
    await expect(page.getByText(/produtos ativos/i)).toBeVisible();

    // Chart and Period Filter
    await expect(page.getByTestId('sales-chart')).toBeVisible();
    await expect(page.getByRole('combobox', { name: /period/i })).toBeVisible();
  });
});
