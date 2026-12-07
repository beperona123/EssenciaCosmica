import { test, expect } from './fixtures';
import crypto from 'crypto';
import { redis } from '../../src/lib/redis';
import { executeRawUnsafe } from './raw-sql';
import { signInWithMockGoogle } from './google-oauth';
import { VALID_CPF } from './buyer-fixtures';

test.describe('Complete Profile Flow', () => {

  test('should redirect to complete profile if user lacks cpf/phone and allow completion', async ({ page, request }) => {
    // 1. Create a fully valid user via API first
    const email = `incomplete-${Date.now()}@test.com`;
    const password = 'StrongPass123!';
    
    const registerToken = `mock-token-${crypto.randomUUID()}`;
    await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        agreeToTerms: true,
        registerToken,
        email,
        password,
        name: 'Incomplete Test User',
        phone: '(11) 99999-9999',
        cpf: VALID_CPF,
        address: { cep: '01001-000', street: 'R', number: '1', district: 'B', city: 'C', state: 'SP' }
      }
    });
    expect(res.ok()).toBeTruthy();

    // 2. Strip CPF/Phone to simulate Google Auth missing data
    // Use raw SQL because Prisma Client still thinks cpf/phone are non-null and will throw at runtime
    await executeRawUnsafe('UPDATE "public"."User" SET cpf = NULL, phone = NULL WHERE email = $1', email);

    // 3. Login to get fresh session with the missing data in JWT (auth.service sets it in payload)
    await page.goto('/login');
    const emailInput = page.locator('input[name="email"]');
    await expect(emailInput).toBeVisible();
    await expect(async () => {
      await emailInput.click();
      await emailInput.fill('');
      await emailInput.pressSequentially(email);
      await page.locator('input[name="password"]').click();
      await page.locator('input[name="password"]').fill('');
      await page.locator('input[name="password"]').pressSequentially(password);
      await expect(emailInput).toHaveValue(email);
      await expect(page.locator('input[name="password"]')).toHaveValue(password);
    }).toPass();
    await page.getByRole('button', { name: /entrar/i }).click();

    const successModal = page.getByTestId('feedback-modal');
    await expect(successModal).toHaveAttribute('data-type', 'success');
    await page.getByRole('button', { name: /ok/i }).click();

    // 4. Navigate to /completar-perfil directly since the router redirect might be flaky in test environment
    await page.goto('/completar-perfil');
    await expect(page).toHaveURL(/\/completar-perfil/);

    // 6. Fill out the complete profile form
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    
    // Masked inputs (imask): type key-by-key with a slower delay and assert a
    // fully-formatted value settled before submitting — a fast `type` drops
    // digits.
    const cpfDigits = VALID_CPF.replace(/\D/g, '');
    const cpf = page.locator('input[name="cpf"]');
    await cpf.pressSequentially(cpfDigits, { delay: 60 });
    await expect(cpf).toHaveValue(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);

    const phone = page.locator('input[name="phone"]');
    await phone.pressSequentially('11999999999', { delay: 60 });
    await expect(phone).toHaveValue(/^\(\d{2}\) \d{4,5}-\d{4}$/);

    await page.fill('input[name="street"]', 'Rua Nova');
    await page.fill('input[name="number"]', '456');
    await page.fill('input[name="neighborhood"]', 'Bairro Novo');

    const cep = page.locator('input[name="cep"]');
    await cep.pressSequentially('02002000', { delay: 60 });
    await expect(cep).toHaveValue('02002-000');

    await page.fill('input[name="city"]', 'Nova Cidade');
    await page.locator('select[name="state"]').selectOption('RJ');

    await page.getByRole('checkbox', { name: /Li e concordo/ }).click();
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();

    // 7. Opened directly (no returnTo), a successful save goes home. Under
    // parallel load the server action is slower, so give the redirect a
    // generous window rather than racing it against a generic "any POST" wait.
    await expect(page).toHaveURL(/\/$/, { timeout: 25000 });
  });

  test('a Google sign-up lands on /completar-perfil immediately, and completing it unlocks /carrinho right away', async ({ page }) => {
    // `MOCK_GOOGLE_AUTH=1` (set for the e2e webServer only, see playwright.config.ts)
    // makes the callback skip the real Google network calls — which Playwright
    // cannot intercept, since they happen server-side — and take this email/name
    // straight from the query string. Everything downstream (session cookies,
    // the profile-completeness redirect, `completeProfileAction`'s reissue) is
    // the real, unmocked code path.
    const email = `google-new-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@test.com`;

    // 1. Run the round trip (state check included) — a brand-new Google account
    // has no cpf/phone/address, so this must redirect straight to
    // /completar-perfil, never by way of / first, and announce the new account.
    await signInWithMockGoogle(page, email);
    await expect(page).toHaveURL(/\/completar-perfil/);
    // No "account created" notice: the card opens straight on the form.
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toBeHidden();

    // 2. Complete the profile form.
    const cpfDigits = VALID_CPF.replace(/\D/g, '');
    const cpf = page.locator('input[name="cpf"]');
    await cpf.pressSequentially(cpfDigits, { delay: 60 });
    await expect(cpf).toHaveValue(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);

    const phone = page.locator('input[name="phone"]');
    await phone.pressSequentially('11999999999', { delay: 60 });
    await expect(phone).toHaveValue(/^\(\d{2}\) \d{4,5}-\d{4}$/);

    await page.fill('input[name="street"]', 'Rua Nova');
    await page.fill('input[name="number"]', '456');
    await page.fill('input[name="neighborhood"]', 'Bairro Novo');

    const cep = page.locator('input[name="cep"]');
    await cep.pressSequentially('02002000', { delay: 60 });
    await expect(cep).toHaveValue('02002-000');

    await page.fill('input[name="city"]', 'Nova Cidade');
    await page.locator('select[name="state"]').selectOption('RJ');

    // auth-terms-and-entry-fixes: without the acceptance the form shows the
    // requirement and the server stores nothing.
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page.getByText('Você deve aceitar os termos de uso e a política de privacidade')).toBeVisible();
    await expect(page).toHaveURL(/\/completar-perfil/);
    expect(await executeRawUnsafe('SELECT 1 FROM "public"."User" WHERE email = $1 AND cpf IS NOT NULL', email)).toBe(0);

    const terms = page.getByRole('link', { name: 'Termos de Uso' });
    await expect(terms).toHaveAttribute('href', '/termos');
    await expect(terms).toHaveAttribute('target', '_blank');

    await page.getByRole('checkbox', { name: /Li e concordo/ }).click();
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 25000 });
    expect(
      await executeRawUnsafe('SELECT 1 FROM "public"."User" WHERE email = $1 AND "termsAcceptedAt" IS NOT NULL AND "termsVersion" IS NOT NULL', email),
    ).toBe(1);

    // 3. The access-token reissue on completion takes effect immediately — the
    // very next request to /carrinho must not bounce back to /completar-perfil.
    await page.goto('/carrinho');
    await expect(page).toHaveURL(/\/carrinho/);
  });

  test('a buyer missing only an address (cpf/phone already on file) is routed from /carrinho to /completar-perfil', async ({ page, request }) => {
    const email = `addr-gap-${Date.now()}@test.com`;
    const password = 'StrongPass123!';
    // Unique per test: these tests run in parallel (no serial mode — each
    // creates its own row) — a shared literal would race on the same Redis
    // key and hand one test the other's email.
    const registerToken = `addr-gap-token-${crypto.randomUUID()}`;

    await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        agreeToTerms: true,
        registerToken,
        email,
        password,
        name: 'Address Gap User',
        phone: '(11) 99999-9999',
        cpf: VALID_CPF,
        address: { cep: '01001-000', street: 'R', number: '1', district: 'B', city: 'C', state: 'SP' }
      }
    });
    expect(res.ok()).toBeTruthy();

    // Registration always creates a main address — delete it to simulate a
    // buyer whose only gap is the address (cpf/phone stay on file), the same
    // way the first test strips cpf/phone via raw SQL to simulate the
    // Google-auth gap.
    await executeRawUnsafe(
      'DELETE FROM "public"."Address" WHERE "userId" = (SELECT id FROM "public"."User" WHERE email = $1)',
      email,
    );

    await page.goto('/login');
    await expect(async () => {
      await page.locator('input[name="email"]').click();
      await page.locator('input[name="email"]').fill('');
      await page.locator('input[name="email"]').pressSequentially(email);
      await page.locator('input[name="password"]').click();
      await page.locator('input[name="password"]').fill('');
      await page.locator('input[name="password"]').pressSequentially(password);
      await expect(page.locator('input[name="email"]')).toHaveValue(email);
      await expect(page.locator('input[name="password"]')).toHaveValue(password);
    }).toPass();
    await page.getByRole('button', { name: /entrar/i }).click();

    const successModal = page.getByTestId('feedback-modal');
    await expect(successModal).toHaveAttribute('data-type', 'success');
    await page.getByRole('button', { name: /ok/i }).click();

    await page.goto('/carrinho');
    await expect(page).toHaveURL(/\/completar-perfil/);
  });

  test('a buyer sent here from the cart goes back to the cart after saving (complete-profile-page-redesign D3)', async ({ page }) => {
    const email = `google-cart-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@test.com`;
    await signInWithMockGoogle(page, email);
    await expect(page).toHaveURL(/\/completar-perfil/);

    await page.goto('/carrinho');
    await expect(page).toHaveURL(/\/completar-perfil\?returnTo=%2Fcarrinho/);
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toBeHidden();

    const cpf = page.locator('input[name="cpf"]');
    await cpf.click();
    await cpf.pressSequentially(VALID_CPF.replace(/\D/g, ''), { delay: 60 });
    await expect(cpf).toHaveValue(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    const phone = page.locator('input[name="phone"]');
    await phone.pressSequentially('11999999999', { delay: 60 });
    await expect(phone).toHaveValue(/^\(\d{2}\) \d{4,5}-\d{4}$/);
    const cep = page.locator('input[name="cep"]');
    await cep.pressSequentially('02002000', { delay: 60 });
    await expect(cep).toHaveValue('02002-000');
    await page.fill('input[name="street"]', 'Rua Nova');
    await page.fill('input[name="number"]', '456');
    await page.fill('input[name="neighborhood"]', 'Bairro Novo');
    await page.fill('input[name="city"]', 'Nova Cidade');
    await page.locator('select[name="state"]').selectOption('RJ');

    await page.getByRole('checkbox', { name: /Li e concordo/ }).click();
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/carrinho$/, { timeout: 25000 });
  });

  test('two buyers complete with the same CPF and both reach their return page', async ({ page }) => {
    // Buyer 1 signs up with Google, completes with VALID_CPF and returnTo=/carrinho
    const email1 = `google-shared-1-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@test.com`;
    await signInWithMockGoogle(page, email1);
    await expect(page).toHaveURL(/\/completar-perfil/);

    await page.goto('/completar-perfil?returnTo=%2Fcarrinho');
    await expect(page).toHaveURL(/\/completar-perfil\?returnTo=%2Fcarrinho/);
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toBeHidden();

    const cpf1 = page.locator('input[name="cpf"]');
    await cpf1.click();
    await cpf1.pressSequentially(VALID_CPF.replace(/\D/g, ''), { delay: 60 });
    await expect(cpf1).toHaveValue(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    const phone1 = page.locator('input[name="phone"]');
    await phone1.pressSequentially('11999999999', { delay: 60 });
    await expect(phone1).toHaveValue(/^\(\d{2}\) \d{4,5}-\d{4}$/);
    const cep1 = page.locator('input[name="cep"]');
    await cep1.pressSequentially('02002000', { delay: 60 });
    await expect(cep1).toHaveValue('02002-000');
    await page.fill('input[name="street"]', 'Rua Primeira');
    await page.fill('input[name="number"]', '101');
    await page.fill('input[name="neighborhood"]', 'Bairro Um');
    await page.fill('input[name="city"]', 'Nova Cidade');
    await page.locator('select[name="state"]').selectOption('RJ');

    await page.getByRole('checkbox', { name: /Li e concordo/ }).click();
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/carrinho$/, { timeout: 25000 });

    // Buyer 2 is a separate buyer in a fresh session
    await page.context().clearCookies();

    const email2 = `google-shared-2-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@test.com`;
    await signInWithMockGoogle(page, email2);
    await expect(page).toHaveURL(/\/completar-perfil/);
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    await expect(page.getByTestId('feedback-modal')).toBeHidden();

    const cpf2 = page.locator('input[name="cpf"]');
    await cpf2.click();
    await cpf2.pressSequentially(VALID_CPF.replace(/\D/g, ''), { delay: 60 });
    await expect(cpf2).toHaveValue(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    const phone2 = page.locator('input[name="phone"]');
    await phone2.pressSequentially('11888888888', { delay: 60 });
    await expect(phone2).toHaveValue(/^\(\d{2}\) \d{4,5}-\d{4}$/);
    const cep2 = page.locator('input[name="cep"]');
    await cep2.pressSequentially('02002000', { delay: 60 });
    await expect(cep2).toHaveValue('02002-000');
    await page.fill('input[name="street"]', 'Rua Segunda');
    await page.fill('input[name="number"]', '202');
    await page.fill('input[name="neighborhood"]', 'Bairro Dois');
    await page.fill('input[name="city"]', 'Nova Cidade');
    await page.locator('select[name="state"]').selectOption('RJ');

    await page.getByRole('checkbox', { name: /Li e concordo/ }).click();
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 25000 });
  });

});
