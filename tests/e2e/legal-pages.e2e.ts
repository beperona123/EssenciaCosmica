import { test, expect } from './fixtures';

test.describe('Legal Pages', () => {
  test('should load Privacy Policy page correctly', async ({ page }) => {
    await page.goto('/privacidade');
    
    // Check title in document
    await expect(page).toHaveTitle(/Política de Privacidade e Cookies/i);
    
    // Check main heading
    const heading = page.getByRole('heading', { name: /Privacidade e/i });
    await expect(heading).toBeVisible();
    
    // Check if PublicHeader is present
    const header = page.locator('header').first();
    await expect(header).toBeVisible();
  });

  test('should load Terms of Use page correctly', async ({ page }) => {
    await page.goto('/termos');
    
    await expect(page).toHaveTitle(/Termos e Condições de Uso/i);
    
    const heading = page.getByRole('heading', { name: /Termos e/i });
    await expect(heading).toBeVisible();
  });

  test('should load Exchanges and Returns page correctly', async ({ page }) => {
    await page.goto('/trocas-e-envio');
    
    await expect(page).toHaveTitle(/Trocas e Devoluções/i);
    
    const heading = page.getByRole('heading', { name: /Trocas e/i });
    await expect(heading).toBeVisible();
  });

  test('Footer should contain exact links to legal pages', async ({ page }) => {
    await page.goto('/');

    const privacyLink = page.locator('footer a', { hasText: 'Política de Privacidade e Cookies' });
    await expect(privacyLink).toBeVisible();
    await expect(privacyLink).toHaveAttribute('href', '/privacidade');

    const termsLink = page.locator('footer a', { hasText: 'Termos e Condições de Uso' });
    await expect(termsLink).toBeVisible();
    await expect(termsLink).toHaveAttribute('href', '/termos');

    const returnsLink = page.locator('footer a', { hasText: 'Trocas e Devoluções' });
    await expect(returnsLink).toBeVisible();
    await expect(returnsLink).toHaveAttribute('href', '/trocas-e-envio');
  });
});
