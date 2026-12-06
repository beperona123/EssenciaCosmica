import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { redis } from '../../src/lib/redis';
import { signInWithMockGoogle } from './google-oauth';
import { VALID_CPF } from './buyer-fixtures';
import { expectHydrated } from './hydration';

/**
 * `address-cep-autofill` / `address-cep-suggest-not-lock` — the CEP suggests the address, a CEP that doesn't exist
 * blocks saving, an outage falls back to manual entry, and the UF is a list.
 * Runs on the MOCK_CEP_LOOKUP fixtures (playwright.config.ts): 01310-100 is
 * Avenida Paulista, São Paulo/SP; 99999-999 doesn't exist; 00000-001 is
 * "unavailable".
 */

async function registerAndSignIn(page: Page, request: APIRequestContext, email: string) {
  const registerToken = `cep-e2e-${email}`;
  await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
  const res = await request.post('/api/auth/register', {
    data: {
      agreeToTerms: true,
      registerToken,
      email,
      password: 'StrongPassword123!',
      name: 'Compradora Teste',
      phone: '(11) 99999-9999',
      cpf: VALID_CPF,
      address: { cep: '01001-000', street: 'X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' },
    },
  });
  expect(res.ok()).toBeTruthy();
  const cookies = res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => {
      const [name, value] = h.value.split(';')[0].split('=');
      return { name, value, domain: 'localhost', path: '/', httpOnly: h.value.includes('HttpOnly'), secure: false };
    });
  await page.context().addCookies(cookies);
}

/** Masked inputs drop Playwright's one-shot clear()/fill(); use the keyboard. */
async function typeCep(input: Locator, digits: string) {
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.press('Backspace');
  await input.pressSequentially(digits, { delay: 40 });
}

test.describe('CEP autofill on /completar-perfil', () => {
  test('a real CEP suggests the address and leaves city and UF editable; a missing one blocks saving', async ({ page }) => {
    // A new Google account has no cpf/phone/address, so it lands here; a
    // complete profile would be redirected away (profile-field-edit-state D7).
    await signInWithMockGoogle(page, `cep-complete-${Date.now()}@test.com`);
    await expect(page).toHaveURL(/\/completar-perfil/);
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();

    const cep = page.locator('input[name="cep"]');
    await typeCep(cep, '01310100');

    await expect(page.locator('input[name="street"]')).toHaveValue('Avenida Paulista');
    await expect(page.locator('input[name="neighborhood"]')).toHaveValue('Bela Vista');
    const city = page.locator('input[name="city"]');
    await expect(city).toHaveValue('São Paulo');
    // `address-cep-suggest-not-lock`: a suggestion, never a lock.
    await expect(city).not.toHaveAttribute('readonly', '');
    await expect(page.locator('select[name="state"]')).toHaveValue('SP');
    await expect(city).not.toHaveAccessibleDescription(/preenchido pelo CEP/i);
    await expect(page.locator('input[name="number"]')).toBeFocused();

    await typeCep(cep, '99999999');
    await expect(page.getByText('CEP não encontrado. Confira os números.')).toBeVisible();
    await expect(city).not.toHaveAttribute('readonly', '');

    await page.getByRole('button', { name: /salvar e continuar/i }).click();
    await expect(page.getByText('CEP não encontrado. Confira os números.')).toBeVisible();
    await expect(page).toHaveURL(/\/completar-perfil/);
  });
});

test.describe('CEP autofill in the /perfil address book', () => {
  async function openNewAddress(page: Page) {
    await page.goto('/perfil');
    await page.getByRole('link', { name: 'Endereços' }).click();
    await page.getByRole('button', { name: 'Adicionar endereço' }).click();
    await expect(page.getByRole('heading', { name: 'Adicionar endereço' })).toBeVisible();
  }

  test('a real CEP suggests the address, the buyer corrects the city, and the address is saved', async ({ page, request }) => {
    await registerAndSignIn(page, request, `cep-book-${Date.now()}@test.com`);
    await openNewAddress(page);

    await typeCep(page.getByLabel('CEP', { exact: true }), '01310100');
    await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('São Paulo');
    await expect(page.getByRole('combobox', { name: 'Estado' })).toHaveValue('SP');
    await expect(page.getByLabel('Número', { exact: true })).toBeFocused();
    await page.getByLabel('Número', { exact: true }).fill('1000');
    // Stale CEP data: the buyer knows better, and the server accepts the city.
    await page.getByLabel('Cidade', { exact: true }).fill('Osasco');

    const submit = page.getByRole('button', { name: 'Adicionar endereço' });
    await expectHydrated(submit);
    await submit.click();
    const modal = page.getByTestId('feedback-modal');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success', { timeout: 15000 });
    await modal.getByRole('button', { name: 'OK' }).click();
    await expect(modal).toBeHidden();

    await expect(page.getByText('Avenida Paulista, 1000')).toBeVisible();
    await expect(page.getByText(/Osasco/).first()).toBeVisible();
  });

  test('a slow save (save request delayed 1.5 s) still ends on the success dialog', async ({ page, request }) => {
    await registerAndSignIn(page, request, `cep-slow-${Date.now()}@test.com`);
    await openNewAddress(page);

    // Server actions are POSTs carrying a `next-action` header; hold only those.
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || !req.headers()['next-action']) return route.fallback();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return route.continue();
    });

    await typeCep(page.getByLabel('CEP', { exact: true }), '01310100');
    await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('São Paulo');
    await page.getByLabel('Número', { exact: true }).fill('1000');

    const submit = page.getByRole('button', { name: 'Adicionar endereço' });
    await expectHydrated(submit);
    await submit.click();
    const modal = page.getByTestId('feedback-modal');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success', { timeout: 15000 });
    await modal.getByRole('button', { name: 'OK' }).click();

    await expect(page.getByText('Avenida Paulista, 1000')).toBeVisible();
  });

  test('when the lookup is unavailable, the buyer fills everything by hand and picks the UF from the list', async ({ page, request }) => {
    await registerAndSignIn(page, request, `cep-manual-${Date.now()}@test.com`);
    await openNewAddress(page);

    await typeCep(page.getByLabel('CEP', { exact: true }), '00000001');
    await expect(page.getByText('Não conseguimos buscar o CEP agora. Preencha o endereço manualmente.')).toBeVisible();

    const city = page.getByLabel('Cidade', { exact: true });
    await expect(city).not.toHaveAttribute('readonly', '');
    await page.getByLabel('Rua / Avenida / Travessa', { exact: true }).fill('Rua da Alfândega');
    await page.getByLabel('Número', { exact: true }).fill('S/N');
    await page.getByLabel('Bairro', { exact: true }).fill('Centro');
    await city.fill('Rio de Janeiro');
    await page.getByRole('combobox', { name: 'Estado' }).selectOption('RJ');

    const submit = page.getByRole('button', { name: 'Adicionar endereço' });
    await expectHydrated(submit);
    await submit.click();
    const modal = page.getByTestId('feedback-modal');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success', { timeout: 15000 });
    await modal.getByRole('button', { name: 'OK' }).click();

    await expect(page.getByText('Rua da Alfândega, S/N')).toBeVisible();
  });
});
