import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { redis } from '../../src/lib/redis';

function generateValidCPF() {
  const n = () => Math.floor(Math.random() * 9);
  const n1 = n(), n2 = n(), n3 = n(), n4 = n(), n5 = n(), n6 = n(), n7 = n(), n8 = n(), n9 = n();
  let d1 = n9 * 2 + n8 * 3 + n7 * 4 + n6 * 5 + n5 * 6 + n4 * 7 + n3 * 8 + n2 * 9 + n1 * 10;
  d1 = 11 - (d1 % 11);
  if (d1 >= 10) d1 = 0;
  let d2 = d1 * 2 + n9 * 3 + n8 * 4 + n7 * 5 + n6 * 6 + n5 * 7 + n4 * 8 + n3 * 9 + n2 * 10 + n1 * 11;
  d2 = 11 - (d2 % 11);
  if (d2 >= 10) d2 = 0;
  return `${n1}${n2}${n3}.${n4}${n5}${n6}.${n7}${n8}${n9}-${d1}${d2}`;
}

async function registerAndSignIn(page: Page, request: APIRequestContext, email: string) {
  const password = 'StrongPassword123!';
  // One token per buyer: tests run in parallel, and a shared key would let one
  // test's registration consume another's.
  const registerToken = `mock-token-${email}`;
  await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
  const res = await request.post('/api/auth/register', {
    data: {
      registerToken,
      email, password, name: 'Profile User', phone: '(11) 99999-9999', cpf: generateValidCPF(),
      address: { cep: '01001-000', street: 'X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' }
    }
  });
  const headersArr = res.headersArray();
  const setCookies = headersArr.filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  const cookiesArr = setCookies.map((c) => {
    const parts = c.split(';');
    const [name, value] = parts[0].split('=');
    return { name, value, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
  await page.context().addCookies(cookiesArr);
}

/**
 * Masked inputs ignore Playwright's one-shot clear()/fill() (only one digit
 * goes, and the full mask then rejects new digits) — clear and type with the
 * keyboard, like a buyer.
 */
async function retypeMasked(input: Locator, digits: string) {
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.press('Backspace');
  await expect(input).toHaveValue('');
  await input.pressSequentially(digits, { delay: 40 });
}

test.describe('Profile Page Access Control', () => {
  test('Should return HTTP 307 redirect when accessing /perfil without a token', async ({ page }) => {
    // Navigate without setting any cookies
    await page.goto('/perfil');
    
    // In Next.js middleware, a redirect usually manifests as the final page being /login
    // We expect the URL to be /login
    expect(page.url()).toContain('/login');
  });

  test('A complete profile opening /completar-perfil lands on /perfil (profile-field-edit-state D7)', async ({ page, request }) => {
    await registerAndSignIn(page, request, `profile-complete-${Date.now()}@test.com`);

    await page.goto('/completar-perfil');

    await expect(page).toHaveURL(/\/perfil$/);
    await expect(page.getByRole('heading', { name: 'Dados pessoais' })).toBeVisible();
  });

  test('Should show error modal when changing password with wrong current password', async ({ page, request }) => {
    await registerAndSignIn(page, request, `profile-sec-${Date.now()}@test.com`);

    // Go to profile and click security tab
    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Segurança' }).click();
    await expect(page.getByRole('heading', { name: 'Segurança' })).toBeVisible();

    // Fill wrong current password
    await page.fill('input[name="currentPassword"]', 'WrongOldPassword123!');
    await page.getByRole('button', { name: /verificar senha/i }).click();

    // Fill new password
    await expect(page.locator('text=Redefina sua Senha')).toBeVisible();
    await page.fill('input[name="password"]', 'NewPassword123!');
    await page.fill('input[name="confirmPassword"]', 'NewPassword123!');
    await page.getByRole('button', { name: /alterar senha/i }).click();

    // Confirm the action in the confirmation modal
    const confirmModal = page.getByTestId('feedback-modal');
    await expect(confirmModal).toBeVisible();
    await page.getByRole('button', { name: /confirmar/i }).click();

    // Expect Error Modal
    const errorModal = page.getByTestId('feedback-modal');
    await expect(errorModal).toBeVisible();
    await expect(errorModal).toHaveAttribute('data-type', 'error');
    await expect(errorModal).toContainText('Senha atual incorreta');
  });
});

test.describe('Profile sections — view and edit states', () => {
  test('Editar lifts the section, a change is marked, and Cancelar asks before discarding it', async ({ page, request }) => {
    await registerAndSignIn(page, request, `profile-edit-${Date.now()}@test.com`);
    await page.goto('/perfil');

    const section = page.getByTestId('editable-section-personal-data');
    const phone = section.getByLabel('Telefone');
    await expect(phone).toHaveValue('(11) 99999-9999');
    await expect(phone).toHaveAttribute('readonly', '');
    await expect(section).toHaveAttribute('data-editing', 'false');

    await page.getByRole('button', { name: 'Editar dados pessoais' }).click();
    await expect(section).toHaveAttribute('data-editing', 'true');
    await expect(page.getByRole('heading', { name: 'Editando dados pessoais' })).toBeVisible();
    await expect(section.getByLabel('Nome', { exact: true })).toBeFocused();
    await expect(section.getByLabel('E-mail')).toHaveAttribute('readonly', '');

    await retypeMasked(phone, '11988887777');
    await expect(phone).toHaveValue('(11) 98888-7777');
    await expect(section.getByText('alterado', { exact: true })).toBeVisible();

    await section.getByRole('button', { name: 'Cancelar' }).click();
    const confirm = page.getByTestId('feedback-modal');
    await expect(confirm).toContainText('Descartar alterações?');
    await confirm.getByRole('button', { name: 'Descartar' }).click();
    await expect(confirm).toBeHidden();

    await expect(section).toHaveAttribute('data-editing', 'false');
    await expect(phone).toHaveValue('(11) 99999-9999');
    await expect(phone).toHaveAttribute('readonly', '');
  });

  test('Saving a change returns the section to view with the new value', async ({ page, request }) => {
    await registerAndSignIn(page, request, `profile-save-${Date.now()}@test.com`);
    await page.goto('/perfil');

    const section = page.getByTestId('editable-section-personal-data');
    await page.getByRole('button', { name: 'Editar dados pessoais' }).click();
    const phone = section.getByLabel('Telefone');
    await retypeMasked(phone, '11988887777');
    await expect(phone).toHaveValue('(11) 98888-7777');
    await section.getByRole('button', { name: 'Salvar alterações' }).click();

    const modal = page.getByTestId('feedback-modal');
    await expect(modal).toContainText('Salvar alterações?');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success');
    await modal.getByRole('button', { name: 'OK' }).click();
    await expect(modal).toBeHidden();

    await expect(section).toHaveAttribute('data-editing', 'false');
    await expect(phone).toHaveValue('(11) 98888-7777');
    await expect(phone).toHaveAttribute('readonly', '');
    await expect(section.getByText('alterado', { exact: true })).toHaveCount(0);

    // Persisted, not just shown: a reload reads it back from the server.
    await page.reload();
    await expect(page.getByTestId('editable-section-personal-data').getByLabel('Telefone')).toHaveValue('(11) 98888-7777');
  });
});
