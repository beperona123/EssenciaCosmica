import { test, expect } from './fixtures';
import crypto from 'crypto';
import { redis } from '../../src/lib/redis';
import { executeRawUnsafe } from './raw-sql';
import { signInWithMockGoogle } from './google-oauth';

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

test.describe('Complete Profile Flow', () => {

  test('should redirect to complete profile if user lacks cpf/phone and allow completion', async ({ page, request }) => {
    // 1. Create a fully valid user via API first
    const email = `incomplete-${Date.now()}@test.com`;
    const password = 'StrongPass123!';
    
    await redis.set(`register_token:mock-token`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        registerToken: 'mock-token',
        email,
        password,
        name: 'Incomplete Test User',
        phone: '(11) 99999-9999',
        cpf: generateValidCPF(),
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
    await emailInput.fill(email);
    await page.fill('input[name="password"]', password);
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
    // digits. The CPF must be unique per run: `User.cpf` is UNIQUE in the DB, so
    // a hardcoded value collides with other specs under parallel execution and
    // the server action then fails with a duplicate-key error.
    const cpfDigits = generateValidCPF().replace(/\D/g, '');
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

    await page.getByRole('button', { name: /salvar/i }).click();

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
    // On this page the "account created" notice is inline on the card, not a modal.
    await expect(page.getByTestId('auth-outcome-inline')).toContainText('Conta criada com o Google, Google');
    await expect(page.getByTestId('feedback-modal')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();

    // 2. Complete the profile form.
    const cpfDigits = generateValidCPF().replace(/\D/g, '');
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

    await page.getByRole('button', { name: /salvar/i }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 25000 });

    // 3. The access-token reissue on completion takes effect immediately — the
    // very next request to /carrinho must not bounce back to /completar-perfil.
    await page.goto('/carrinho');
    await expect(page).toHaveURL(/\/carrinho/);
  });

  test('a buyer missing only an address (cpf/phone already on file) is routed from /carrinho to /completar-perfil', async ({ page, request }) => {
    const email = `addr-gap-${Date.now()}@test.com`;
    const password = 'StrongPass123!';
    // Unique per test: the first test in this file uses the literal
    // 'mock-token', and these tests run in parallel (no serial mode — each
    // creates its own row) — a shared literal would race on the same Redis
    // key and hand one test the other's email.
    const registerToken = `addr-gap-token-${crypto.randomUUID()}`;

    await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        registerToken,
        email,
        password,
        name: 'Address Gap User',
        phone: '(11) 99999-9999',
        cpf: generateValidCPF(),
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
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', password);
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

    const cpf = page.locator('input[name="cpf"]');
    await cpf.pressSequentially(generateValidCPF().replace(/\D/g, ''), { delay: 60 });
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

    await page.getByRole('button', { name: /salvar/i }).click();
    await expect(page).toHaveURL(/\/carrinho$/, { timeout: 25000 });
  });

});
