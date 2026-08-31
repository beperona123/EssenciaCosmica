import { test, expect } from '@playwright/test';

test.describe('Admin Products CRUD', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to the products listing page
    await page.goto('/admin/products');
  });

  test('should list products and show empty state if none exist', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /produtos/i })).toBeVisible();
    
    // We assume the table is present. We can look for table rows or empty state
    const table = page.getByRole('table');
    await expect(table).toBeVisible();
  });

  test('should create a new product and show success toast', async ({ page }) => {
    await page.getByRole('button', { name: /novo produto/i }).click();
    
    // Verify we navigated to the form
    await expect(page).toHaveURL(/\/admin\/products\/new/);
    await expect(page.getByRole('heading', { name: /criar produto/i })).toBeVisible();

    // Fill out the form
    await page.getByLabel(/nome/i).fill('Test Product');
    await page.getByLabel(/categoria/i).fill('Oleo');
    await page.getByLabel(/tarot card/i).fill('A Estrela');
    await page.getByLabel(/descrição/i).fill('Descrição do produto');
    await page.getByLabel(/preço/i).fill('100.50');
    await page.getByLabel(/estoque/i).fill('10');

    // Submit the form
    await page.getByRole('button', { name: /salvar/i }).click();

    // Wait for the CustomToast (sonner/toast element) to appear with success message
    const toast = page.getByText(/produto criado com sucesso/i);
    await expect(toast).toBeVisible();

    // Verify it navigates back to list
    await expect(page).toHaveURL(/\/admin\/products/);
  });

  test('should update a product and show success toast', async ({ page }) => {
    // Wait for mock data to load in table
    const firstProductEditButton = page.getByRole('button', { name: /editar/i }).first();
    await expect(firstProductEditButton).toBeVisible();
    await firstProductEditButton.click();

    // Fill out updated information
    await page.getByLabel(/nome/i).fill('Updated Product Name');
    await page.getByRole('button', { name: /salvar/i }).click();

    // Assert Toast
    const toast = page.getByText(/produto atualizado com sucesso/i);
    await expect(toast).toBeVisible();
  });

  test('should delete a product, confirm in FeedbackModal, and show toast', async ({ page }) => {
    const firstProductDeleteButton = page.getByRole('button', { name: /excluir/i }).first();
    await expect(firstProductDeleteButton).toBeVisible();
    await firstProductDeleteButton.click();

    // Verify FeedbackModal appears (from reusable/ui/FeedbackModal)
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(/você tem certeza/i);
    await expect(modal).toContainText(/esta ação não poderá ser desfeita/i);

    // Confirm deletion
    await page.getByRole('button', { name: /confirmar/i }).click();

    // Assert Toast
    const toast = page.getByText(/produto excluído com sucesso/i);
    await expect(toast).toBeVisible();
  });
});
