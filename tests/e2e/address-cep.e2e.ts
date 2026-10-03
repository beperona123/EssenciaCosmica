import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { redis } from '../../src/lib/redis';
import { signInWithMockGoogle } from './google-oauth';

/**
 * `address-cep-autofill` — the CEP fills the address, a CEP that doesn't exist
 * blocks saving, an outage falls back to manual entry, and the UF is a list.
 * Runs on the MOCK_CEP_LOOKUP fixtures (playwright.config.ts): 01310-100 is
 * Avenida Paulista, São Paulo/SP; 99999-999 doesn't exist; 00000-001 is
 * "unavailable".
 */

function generateValidCPF() {
  const n = () => Math.floor(Math.random() * 9);
  const d = Array.from({ length: 9 }, n);
  let d1 = d.reduce((sum, v, i) => sum + v * (10 - i), 0);
  d1 = 11 - (d1 % 11);
  if (d1 >= 10) d1 = 0;
  let d2 = [...d, d1].reduce((sum, v, i) => sum + v * (11 - i), 0);
  d2 = 11 - (d2 % 11);
  if (d2 >= 10) d2 = 0;
  const s = [...d, d1, d2].join('');
  return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
}

async function registerAndSignIn(page: Page, request: APIRequestContext, email: string) {
  const registerToken = `cep-e2e-${email}`;
  await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
  const res = await request.post('/api/auth/register', {
    data: {
      registerToken,
      email,
      password: 'StrongPassword123!',
      name: 'Compradora Teste',
      phone: '(11) 99999-9999',
      cpf: generateValidCPF(),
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
  test('a real CEP fills the address and locks city and UF; a missing one blocks saving', async ({ page }) => {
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
    await expect(city).toHaveAttribute('readonly', '');
    await expect(page.locator('input[name="state"]')).toHaveValue('SP — São Paulo');
    // Recessed and locked, not annotated (address-cep-autofill D5).
    await expect(page.getByText('Cidade e estado preenchidos pelo CEP.')).toHaveCount(0);
    await expect(city).toHaveAccessibleDescription(/preenchido pelo CEP/i);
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
    await page.getByRole('button', { name: 'Endereços' }).click();
    await page.getByRole('button', { name: 'Adicionar endereço' }).click();
    await expect(page.getByRole('heading', { name: 'Adicionar endereço' })).toBeVisible();
  }

  test('a real CEP fills the form, and the saved card shows the looked-up street', async ({ page, request }) => {
    await registerAndSignIn(page, request, `cep-book-${Date.now()}@test.com`);
    await openNewAddress(page);

    await typeCep(page.getByLabel('CEP', { exact: true }), '01310100');
    await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('São Paulo');
    await expect(page.getByLabel('Estado', { exact: true })).toHaveValue('SP — São Paulo');
    await expect(page.getByLabel('Número', { exact: true })).toBeFocused();
    await page.getByLabel('Número', { exact: true }).fill('1000');

    await page.getByRole('button', { name: 'Adicionar endereço' }).click();
    const modal = page.getByTestId('feedback-modal');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success');
    await modal.getByRole('button', { name: 'OK' }).click();
    await expect(modal).toBeHidden();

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

    await page.getByRole('button', { name: 'Adicionar endereço' }).click();
    const modal = page.getByTestId('feedback-modal');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal).toHaveAttribute('data-type', 'success');
    await modal.getByRole('button', { name: 'OK' }).click();

    await expect(page.getByText('Rua da Alfândega, S/N')).toBeVisible();
  });
});
