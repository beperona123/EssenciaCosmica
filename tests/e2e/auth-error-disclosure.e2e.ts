import { test, expect, CONSENT_COOKIE } from './fixtures';
import { redis } from '../../src/lib/redis';
import { VALID_CPF } from './buyer-fixtures';

/**
 * `user-safe-error-messages` — sign-up and password recovery never reveal
 * whether an email already has an account. (The delivery-failure path is
 * covered by tests/integration/auth-error-disclosure.integration.ts: e2e
 * runs with email sending stubbed.)
 */

const PASSWORD = 'StrongPass123!';

test.describe('Auth error disclosure', () => {
  test.beforeEach(async ({ page }) => {
    const uniqueIp = `10.1.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp });
    await page.context().clearCookies();
    await page.context().addCookies([CONSENT_COOKIE]);
  });

  async function registerAccount(request: import('@playwright/test').APIRequestContext, email: string) {
    const token = `disclosure-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await redis.set(`register_token:${token}`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        agreeToTerms: true,
        registerToken: token,
        email,
        password: PASSWORD,
        name: 'Conta Existente',
        phone: '(11) 99999-9999',
        cpf: VALID_CPF,
        address: { cep: '01001-000', street: 'Praça da Sé', number: '1', district: 'Sé', city: 'São Paulo', state: 'SP' },
      },
    });
    expect(res.ok()).toBeTruthy();
  }

  async function requestSignUpCode(page: import('@playwright/test').Page, email: string) {
    await page.goto('/cadastro');
    const emailInput = page.locator('input[name="email"]');
    await expect(emailInput).toBeVisible();
    await emailInput.fill(email);
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/auth/register-otp') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /cadastrar email/i }).click();
    const response = await responsePromise;
    const modal = page.getByTestId('feedback-modal');
    await expect(modal).toBeVisible();
    return { status: response.status(), body: await response.json(), modal };
  }

  test('sign-up with an existing account\'s email shows the same "Verifique seu e-mail" modal as a new email', async ({
    page,
    request,
  }) => {
    const existingEmail = `disclosure-existing-${Date.now()}@test.com`;
    await registerAccount(request, existingEmail);

    const existing = await requestSignUpCode(page, existingEmail);
    await expect(existing.modal).toHaveAttribute('data-type', 'success');
    await expect(existing.modal).toContainText('Verifique seu e-mail');
    const existingText = await existing.modal.innerText();
    await page.getByRole('button', { name: /ok/i }).click();
    await expect(existing.modal).toBeHidden();

    const fresh = await requestSignUpCode(page, `disclosure-new-${Date.now()}@test.com`);
    await expect(fresh.modal).toHaveAttribute('data-type', 'success');
    expect(await fresh.modal.innerText()).toBe(existingText);
    expect({ status: fresh.status, body: fresh.body }).toEqual({ status: existing.status, body: existing.body });
  });

  test('recovery with an unknown email shows the neutral message and moves on to the code step', async ({ page }) => {
    await page.goto('/recuperar-senha');
    const emailInput = page.locator('input[name="email"]');
    await expect(emailInput).toBeVisible();
    await emailInput.fill(`disclosure-nobody-${Date.now()}@test.com`);

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/auth/reset-otp') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /enviar código/i }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(200);

    const modal = page.getByTestId('feedback-modal');
    await expect(modal).toHaveAttribute('data-type', 'info');
    await expect(modal).toContainText('Se este e-mail estiver cadastrado, enviaremos um código para redefinir sua senha.');
    await expect(modal).not.toContainText(/não encontrado/i);
    await page.getByRole('button', { name: /ok/i }).click();
    await expect(modal).toBeHidden();
    await expect(page.getByText('Confirme seu código')).toBeVisible();
  });
});
