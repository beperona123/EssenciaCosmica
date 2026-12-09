import { test, expect, CONSENT_COOKIE } from './fixtures';
import { redis } from '../../src/lib/redis';
import { db } from '../../src/prisma/db';
import crypto from 'crypto';
import { VALID_CPF } from './buyer-fixtures';
import { expectHydrated } from './hydration';

async function sessionForEmail(email: string) {
  const user = await db.orm.public.User.where({ email }).first();
  return user ? db.orm.public.Session.where({ userId: user.id }).first() : null;
}

test.describe('Authentication Flows', () => {

  test.beforeEach(async ({ page }) => {
    const uniqueIp = `10.0.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp });
    // Clears stale auth cookies for a clean slate, but that also wipes the
    // shared fixture's pre-consented cookie — re-add it so the
    // CookieConsentBanner doesn't pop up mid-flow and intercept clicks.
    await page.context().clearCookies();
    await page.context().addCookies([CONSENT_COOKIE]);
  });

  test.describe('Cadastro Flow', () => {
    test('Should return HTTP 429 when spamming OTP request', async ({ page }) => {
      await page.goto('/cadastro');
      
      const uniqueEmail = `spam-otp-${Date.now()}@test.com`;
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await expect(async () => {
        await emailInput.click();
        await emailInput.fill('');
        await emailInput.pressSequentially(uniqueEmail);
        await expect(emailInput).toHaveValue(uniqueEmail);
      }).toPass();
      
      const submitButton = page.getByRole('button', { name: /cadastrar email/i });
      const initialResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/register-otp') && res.request().method() === 'POST');
      await submitButton.click();
      await initialResponsePromise;
      
      // Close initial success modal
      const emailModal = page.getByTestId('feedback-modal');
      await expect(emailModal).toHaveAttribute('data-type', 'success');
      await expect(emailModal).toContainText('Verifique seu e-mail');
      await page.getByRole('button', { name: /ok/i }).click();
      await expect(emailModal).toBeHidden();

      // Ensure Step 1 (Code Form) is mounted and visible
      await expect(page.getByText('Insira o Código')).toBeVisible();

      // The email limit is 3 requests. 1 was already made.
      // So i=0 and i=1 will return 200, i=2 and i=3 will return 429.
      const generateAgainButton = page.getByRole('button', { name: /gerar novamente/i });
      
      for (let i = 0; i < 4; i++) {
        const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/register-otp') && res.request().method() === 'POST');
        await generateAgainButton.click();
        const response = await responsePromise;
        
        if (i < 2) {
          expect(response.status()).toBe(200);
          const successModal = page.getByTestId('feedback-modal');
          await expect(successModal).toHaveAttribute('data-type', 'success');
          await expect(successModal).toContainText('Código gerado');
          await page.getByRole('button', { name: /ok/i }).click();
          await expect(successModal).toBeHidden();
        } else {
          expect(response.status()).toBe(429);
          const errorModal = page.getByTestId('feedback-modal');
          await expect(errorModal).toHaveAttribute('data-type', 'error');
          await expect(errorModal).toContainText(/limite de códigos|Muitas requisições|limite de tentativas/i);
          await page.getByRole('button', { name: /ok/i }).click();
          await expect(errorModal).toBeHidden();
        }
      }
    });

    test('Should complete the successful registration flow', async ({ page }) => {
      await page.goto('/cadastro');
      
      const uniqueEmail = `new-e2e-user-${Date.now()}@test.com`;
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await expect(async () => {
        await emailInput.click();
        await emailInput.fill('');
        await emailInput.pressSequentially(uniqueEmail);
        await expect(emailInput).toHaveValue(uniqueEmail);
      }).toPass();
      
      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/register-otp') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /cadastrar email/i }).click();
      
      const response = await responsePromise;
      expect(response.status()).toBe(200);

      const successModal1 = page.getByTestId('feedback-modal');
      await expect(successModal1).toHaveAttribute('data-type', 'success');
      await expect(successModal1).toContainText('Verifique seu e-mail');
      await page.getByRole('button', { name: /ok/i }).click();
      await expect(successModal1).toBeHidden();

      // Wait for step 1 animation and visibility
      await expect(page.getByText('Insira o Código')).toBeVisible();
      
      const codeInputs = page.getByRole('textbox');
      await codeInputs.first().fill('123456');
      
      const otpResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/verify-otp') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /confirmar código/i }).click();
      
      const otpResponse = await otpResponsePromise;
      expect(otpResponse.status()).toBe(200);
      
      const successModal2 = page.getByTestId('feedback-modal');
      await expect(successModal2).toHaveAttribute('data-type', 'success');
      await expect(successModal2).toContainText('Código confirmado');
      await page.getByRole('button', { name: /ok/i }).click();
      await expect(successModal2).toBeHidden();
      
      // Wait for step 2 (Personal & Address data)
      await expect(page.getByText('Insira suas Informações')).toBeVisible();
      
      await page.fill('input[name="firstName"]', 'John');
      await page.fill('input[name="lastName"]', 'Doe E2E');

      const cpfDigits = VALID_CPF.replace(/\D/g, '');
      await page.locator('input[name="cpf"]').type(cpfDigits, { delay: 10 });
      await page.locator('input[name="phone"]').type('11999999999', { delay: 10 });
      
      await page.fill('input[name="street"]', 'Rua Teste E2E');
      await page.fill('input[name="number"]', '123');
      await page.fill('input[name="neighborhood"]', 'Bairro Teste');
      await page.fill('input[name="complement"]', 'Apto 1');
      await page.locator('input[name="cep"]').type('01001000', { delay: 10 });
      await page.fill('input[name="city"]', 'São Paulo');
      await page.locator('select[name="state"]').selectOption('SP');

      await page.getByRole('button', { name: /continuar/i }).click();

      // Wait for step 3 (Password and Terms)
      await expect(page.getByText('Crie uma senha')).toBeVisible();
      
      await page.fill('input[name="password"]', 'StrongPass123!');
      await page.fill('input[name="confirmPassword"]', 'StrongPass123!');
      
      // auth-terms-and-entry-fixes: the terms open the real pages in a new tab,
      // and sign-up is refused until they are accepted.
      const terms = page.getByRole('link', { name: 'Termos de Uso', exact: true });
      await expect(terms).toHaveAttribute('href', '/termos');
      await expect(terms).toHaveAttribute('target', '_blank');
      await expect(page.getByRole('link', { name: 'Política de Privacidade', exact: true })).toHaveAttribute('href', '/privacidade');
      await page.getByRole('button', { name: /concluir cadastro/i }).click();
      await expect(page.getByText('Você deve aceitar os termos de uso e a política de privacidade')).toBeVisible();
      await expect(page.locator('input[name="password"]')).toHaveValue('StrongPass123!');

      await page.locator('button[role="checkbox"]').click();
      
      const registerResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/register') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /concluir cadastro/i }).click();
      
      const registerResponse = await registerResponsePromise;
      expect(registerResponse.status()).toBe(201);
      
      // Final confirmation modal
      const successModal3 = page.getByTestId('feedback-modal');
      await expect(successModal3).toHaveAttribute('data-type', 'success');
      await expect(successModal3).toContainText('Parabéns!');
      await page.getByRole('button', { name: /ok/i }).click();
      
      await expect(page).toHaveURL('/', { timeout: 10000 });
    });

    test('Should block OTP verification after 5 failed attempts', async ({ page }) => {
      await page.goto('/cadastro');
      
      const uniqueEmail = `blocked-otp-${Date.now()}@test.com`;
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await expect(async () => {
        await emailInput.click();
        await emailInput.fill('');
        await emailInput.pressSequentially(uniqueEmail);
        await expect(emailInput).toHaveValue(uniqueEmail);
      }).toPass();
      
      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/register-otp') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /cadastrar email/i }).click();
      await responsePromise;

      const emailModal = page.getByTestId('feedback-modal');
      await expect(emailModal).toBeVisible();
      await page.getByRole('button', { name: /ok/i }).click();
      await expect(emailModal).toBeHidden();
      
      // Wait for step 1 (Code Form) to be visible before interacting
      await expect(page.getByText('Insira o Código')).toBeVisible();
      
      const codeInputs = page.getByRole('textbox');
      
      // Try wrong OTP 5 times
      for (let i = 0; i < 5; i++) {
        await codeInputs.first().fill('000000');
        const confirmButton = page.getByRole('button', { name: /confirmar código/i });
        await expect(confirmButton).toBeEnabled();

        const verifyPromise = page.waitForResponse(res => res.url().includes('/api/auth/verify-otp') && res.request().method() === 'POST');
        await confirmButton.click();
        
        const response = await verifyPromise;
        if (i < 4) {
          expect(response.status()).toBe(401);
          const errorModal = page.getByTestId('feedback-modal');
          await expect(errorModal).toHaveAttribute('data-type', 'error');
          await page.getByRole('button', { name: /ok/i }).click();
          await expect(errorModal).toBeHidden();
        } else {
          expect(response.status()).toBe(429);
          const errorModal = page.getByTestId('feedback-modal');
          await expect(errorModal).toHaveAttribute('data-type', 'error');
          await page.getByRole('button', { name: /ok/i }).click();
          await expect(errorModal).toBeHidden();
        }
      }
    });
  });

  test.describe('Login Flow', () => {
    test('Should return HTTP 401 on invalid credentials', async ({ page }) => {
      await page.goto('/login');
      
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await emailInput.clear();
      // Unique per run: login is limited to 5 attempts per e-mail per 15 min, so a fixed address
      // turns into 429 on the 6th run inside that window (repeat runs, back-to-back gates).
      const wrongEmail = `wrong-${crypto.randomUUID().slice(0, 8)}@test.com`;
      await expect(async () => {
        await emailInput.click();
        await emailInput.fill('');
        await emailInput.pressSequentially(wrongEmail);
        await page.locator('input[name="password"]').click();
        await page.locator('input[name="password"]').fill('');
        await page.locator('input[name="password"]').pressSequentially('WrongPassword123!');
        await expect(emailInput).toHaveValue(wrongEmail);
        await expect(page.locator('input[name="password"]')).toHaveValue('WrongPassword123!');
      }).toPass();
      
      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/login') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /entrar/i }).click();
      
      const response = await responsePromise;
      expect(response.status()).toBe(401);

      const errorModal = page.getByTestId('feedback-modal');
      await expect(errorModal).toHaveAttribute('data-type', 'error');
      await expect(errorModal).toContainText('Credenciais inválidas');
    });

    test('Should complete the successful login flow', async ({ page, request }) => {
      // 1. Create a user via API
      const email = `login-success-${Date.now()}@test.com`;
      const password = 'StrongPass123!';
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      
      const res = await request.post('/api/auth/register', {
        data: {
          agreeToTerms: true,
          registerToken,
          email,
          password,
          name: 'Login User',
          phone: '(11) 99999-9999',
          cpf: VALID_CPF,
          address: { cep: '01001-000', street: 'Rua Login', number: '10', district: 'Centro', city: 'Sao Paulo', state: 'SP' }
        }
      });
      expect(res.ok()).toBeTruthy();

      // 2. Navigate to /login
      await page.goto('/login');
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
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

      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/login') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /entrar/i }).click();

      const response = await responsePromise;
      expect(response.status()).toBe(200);

      // Verify success modal
      const successModal = page.getByTestId('feedback-modal');
      await expect(successModal).toHaveAttribute('data-type', 'success');
      await expect(successModal).toContainText('Login realizado com sucesso');
      await page.getByRole('button', { name: /ok/i }).click();

      await expect(page).toHaveURL('/', { timeout: 10000 });
    });

    test('Should refresh token successfully via proxy middleware', async ({ page, request }) => {
      // 1. Create a user manually via API
      const email = `refresh-test-${Date.now()}@test.com`;
      const pass = 'StrongPass123!';
      
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      const res = await request.post('/api/auth/register', {
        data: {
          agreeToTerms: true,
          registerToken,
          email,
          password: pass,
          name: 'Refresh User',
          phone: '(11) 99999-9999',
          cpf: VALID_CPF,
          address: { cep: '01001-000', street: 'X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' }
        }
      });
      if (!res.ok()) {
        console.log('Register failed in refresh test:', await res.json());
      }
      expect(res.ok()).toBeTruthy();

      // Get cookies from the register response
      const headersArr = res.headersArray();
      const setCookies = headersArr.filter(h => h.name.toLowerCase() === 'set-cookie').map(h => h.value);
      
      // Inject cookies into the browser page context
      const cookiesArr = setCookies.map(c => {
        const parts = c.split(';');
        const [name, value] = parts[0].split('=');
        return {
          name, value,
          domain: 'localhost', path: '/',
          httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure')
        };
      });

      await page.context().addCookies(cookiesArr);

      // Save original session info
      const initialSession = await sessionForEmail(email);
      expect(initialSession).toBeDefined();

      // Go to a protected route to verify we are logged in
      await page.goto('/perfil');
      await expect(page.url()).toContain('/perfil');

      // Now, delete the access token cookie to simulate expiration
      await page.context().clearCookies({ name: 'accessToken' });
      
      // Reload page. The middleware should intercept the request, see no accessToken,
      // but see refreshToken, and call /api/auth/refresh to rotate it.
      await page.goto('/perfil');
      
      // If it worked, we shouldn't be redirected to /login
      await expect(page.url()).toContain('/perfil');
      
      // Check the new cookies
      const updatedCookies = await page.context().cookies();
      expect(updatedCookies.find(c => c.name === 'accessToken')).toBeDefined();
      expect(updatedCookies.find(c => c.name === 'refreshToken')).toBeDefined();

      // Check DB that session is updated but expiresAt is the SAME
      const updatedSession = await sessionForEmail(email);
      expect(updatedSession?.id).toBe(initialSession?.id); // Same session ID
      expect(updatedSession?.refreshTokenHash).not.toBe(initialSession?.refreshTokenHash); // Different hashed refresh token
      expect(new Date(updatedSession!.expiresAt).getTime()).toBe(new Date(initialSession!.expiresAt).getTime()); // Same expiration
    });
  });

  // `session-state-consistency`: a returning buyer whose 15-minute access token
  // expired (only the 7-day refresh token is left) is signed in on any page,
  // and the header never disagrees with the server.
  test.describe('Returning buyer with only a refresh token', () => {
    async function registerAndGetCookies(request: import('@playwright/test').APIRequestContext, email: string) {
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      const res = await request.post('/api/auth/register', {
        data: {
          agreeToTerms: true,
          registerToken, email, password: 'StrongPass123!', name: 'Retorno Buyer',
          phone: '(11) 99999-9999', cpf: VALID_CPF,
          address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'SP' },
        },
      });
      expect(res.ok()).toBeTruthy();
      return res.headersArray()
        .filter(h => h.name.toLowerCase() === 'set-cookie')
        .map(h => {
          const [name, value] = h.value.split(';')[0].split('=');
          return { name, value, domain: 'localhost', path: '/', httpOnly: true, secure: h.value.includes('Secure') };
        });
    }

    test('is signed in on the home page on first load', async ({ page, request }) => {
      const cookies = await registerAndGetCookies(request, `returning-home-${Date.now()}@test.com`);
      await page.context().addCookies(cookies.filter(c => c.name === 'refreshToken'));

      await page.goto('/');

      await expect(page.getByTestId('profile-menu-trigger')).toHaveAttribute('aria-label', 'Retorno');
      const jar = await page.context().cookies();
      expect(jar.find(c => c.name === 'accessToken')).toBeDefined();
    });

    test('a guest-looking header catches up when "Login" bounces back home', async ({ page, request }) => {
      const cookies = await registerAndGetCookies(request, `returning-login-${Date.now()}@test.com`);

      // The page renders as a guest (no Server Action call without hasSession=1),
      // then a live refresh token appears (e.g. the buyer signed in from another tab).
      await page.goto('/');
      const trigger = page.getByTestId('profile-menu-trigger');
      await expectHydrated(trigger);
      await expect(trigger).toHaveAttribute('aria-label', 'Minha conta');
      await page.context().addCookies(cookies.filter(c => c.name === 'refreshToken'));

      await trigger.click();
      const loginLink = page.locator('a[href="/login"]').first();
      await expect(loginLink).toBeVisible();
      await loginLink.click();

      // The proxy refreshes the session and sends the buyer home; the header follows.
      await expect(trigger).toHaveAttribute('aria-label', 'Retorno');
      await expect(page).toHaveURL(/\/$/);
    });

    test('a dead refresh token is cleared and the visitor is a guest', async ({ page }) => {
      await page.context().addCookies([
        { name: 'refreshToken', value: 'not-a-real-token', domain: 'localhost', path: '/', httpOnly: true, secure: false },
      ]);

      await page.goto('/');

      await expect(page.getByTestId('profile-menu-trigger')).toHaveAttribute('aria-label', 'Minha conta');
      const jar = await page.context().cookies();
      expect(jar.find(c => c.name === 'refreshToken')).toBeUndefined();
    });
  });

  test.describe('Password Reset Flow', () => {
    test('the first step offers a way back to /login (auth-terms-and-entry-fixes)', async ({ page }) => {
      await page.goto('/recuperar-senha');
      const backLink = page.getByRole('link', { name: 'Voltar ao login' });
      await expectHydrated(backLink);
      await backLink.click();
      await expect(page).toHaveURL(/\/login/);
    });

    test('Should return HTTP 429 when spamming reset OTP request', async ({ page, request }) => {
      await page.goto('/recuperar-senha');
      
      const uniqueEmail = `spam-reset-${Date.now()}@test.com`;
      const pass = 'StrongPass123!';
      
      const spamToken = `mock-token-spam-${crypto.randomUUID()}`;
      await redis.set(`register_token:${spamToken}`, uniqueEmail, 'EX', 1800);
      
      await request.post('/api/auth/register', {
        data: {
          agreeToTerms: true,
          registerToken: spamToken,
          email: uniqueEmail,
          password: pass,
          name: 'Spam User',
          phone: '(11) 99999-9999',
          cpf: VALID_CPF,
          address: { cep: '01001-000', street: 'Rua Login', number: '10', district: 'Centro', city: 'Sao Paulo', state: 'SP' }
        }
      });
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await emailInput.fill(uniqueEmail);
      
      const submitButton = page.getByRole('button', { name: /enviar código/i });
      const initialResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/reset-otp') && res.request().method() === 'POST');
      await submitButton.click();
      await initialResponsePromise;
      
      const emailModal = page.getByTestId('feedback-modal');
      await expect(emailModal).toHaveAttribute('data-type', 'info');
      await page.getByRole('button', { name: /ok/i }).click();

      await expect(page.getByText('Confirme seu código')).toBeVisible();

      const generateAgainButton = page.getByRole('button', { name: /enviar novamente/i });
      
      // Limit is 3, first one used. Trying 4 more times.
      for (let i = 0; i < 4; i++) {
        const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/reset-otp') && res.request().method() === 'POST');
        await generateAgainButton.click();
        const response = await responsePromise;
        
        if (i < 2) {
          expect(response.status()).toBe(200);
          // The resend button is `disabled` while its request is in flight (`isResending` in
          // RecoveryFlow); the response can arrive before that flag clears, so wait for it to
          // re-enable instead of sleeping. Success only shows a toast: no modal blocks the next click.
          await expect(generateAgainButton).toBeEnabled();
        } else {
          expect(response.status()).toBe(429);
          // Assuming it shows the FeedbackModal with error on 429
          const errorModal = page.getByTestId('feedback-modal');
          await expect(errorModal).toHaveAttribute('data-type', 'error');
          await expect(errorModal).toContainText(/Muitas requisições|limite de tentativas/i);
          await page.getByRole('button', { name: /ok/i }).click();
          await expect(errorModal).toBeHidden();
        }
      }
      
      await redis.del('rate_limit:reset_otp_request:ip:127.0.0.1');
      await redis.del('rate_limit:reset_otp_request:ip:::1');
      await redis.del('rate_limit:reset_otp_request:ip:unknown');
      const hashedEmail = crypto.createHash('sha256').update(uniqueEmail.toLowerCase()).digest('hex');
      await redis.del(`rate_limit:reset_otp_request:id:${hashedEmail}`);
    });

    test('Should complete the successful password reset flow', async ({ page, request }) => {
      // Create user first
      const email = `reset-success-${Date.now()}@test.com`;
      const password = 'OldPassword123!';
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      const registerRes = await request.post('/api/auth/register', {
        data: {
          agreeToTerms: true,
          registerToken,
          email, password, name: 'Reset User', phone: '(11) 99999-9999', cpf: VALID_CPF,
          address: { cep: '01001-000', street: 'R', number: '1', district: 'B', city: 'Cid', state: 'SP' }
        }
      });
      expect(registerRes.ok()).toBeTruthy();

      await page.goto('/recuperar-senha');
      
      const emailInput = page.locator('input[name="email"]');
      await expectHydrated(emailInput);
      await emailInput.fill(email);
      
      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/reset-otp') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /enviar código/i }).click();
      await responsePromise;

      const infoModal = page.getByTestId('feedback-modal');
      await expect(infoModal).toHaveAttribute('data-type', 'info');
      await page.getByRole('button', { name: /ok/i }).click();
      
      await expect(page.getByText('Confirme seu código')).toBeVisible();
      
      const codeInputs = page.getByRole('textbox');
      await codeInputs.first().fill('123456');
      
      const otpResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/reset-verify') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /confirmar código/i }).click();
      await otpResponsePromise;
      
      const successModal2 = page.getByTestId('feedback-modal');
      await expect(successModal2).toHaveAttribute('data-type', 'success');
      await page.getByRole('button', { name: /ok/i }).click();
      
      // Step 3
      await expect(page.getByText('Redefina sua senha')).toBeVisible();
      
      await page.fill('input[name="password"]', 'NewStrongPass123!');
      await page.fill('input[name="confirmPassword"]', 'NewStrongPass123!');
      
      const resetResponsePromise = page.waitForResponse(res => res.url().includes('/api/auth/reset-password') && res.request().method() === 'POST');
      await page.getByRole('button', { name: /alterar minha senha/i }).click();
      const resetResponse = await resetResponsePromise;
      expect(resetResponse.status()).toBe(200);
      
      const successModal3 = page.getByTestId('feedback-modal');
      await expect(successModal3).toHaveAttribute('data-type', 'success');
      await page.getByRole('button', { name: /fazer login/i }).click();
      
      await expect(page).toHaveURL(/\/login/);
    });
  });

  test.describe('Logout Flow', () => {
    test('Should redirect to login if unauthenticated user accesses /perfil', async ({ page }) => {
      await page.goto('/perfil');
      // Should eventually redirect to /login
      await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
    });

    test('Should send a signed-in buyer away from /login and /cadastro, with no sign-out prompt', async ({ page, request }) => {
      // google-login-session-handoff D2: guest-only pages.
      const email = `already-logged-login-${Date.now()}@test.com`;
      const pass = 'StrongPass123!';
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      const res = await request.post('/api/auth/register', {
        data: { agreeToTerms: true, registerToken, email, password: pass, name: 'Logout User', phone: '(11) 99999-9999', cpf: VALID_CPF, address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'SP' } }
      });
      const headersArr = res.headersArray();
      const setCookies = headersArr.filter(h => h.name.toLowerCase() === 'set-cookie').map(h => h.value);
      const cookiesArr = setCookies.map(c => {
        const parts = c.split(';');
        const [name, value] = parts[0].split('=');
        return { name, value, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
      });
      await page.context().addCookies(cookiesArr);

      for (const path of ['/login', '/cadastro']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByTestId('feedback-modal')).toBeHidden();
      }

      // Still signed in: nothing logged the buyer out.
      const finalCookies = await page.context().cookies();
      expect(finalCookies.find(c => c.name === 'accessToken')).toBeDefined();
    });

    test('Should logout from Profile page button', async ({ page, request }) => {
      const email = `profile-logout-${Date.now()}@test.com`;
      const pass = 'StrongPass123!';
      const registerToken = `mock-token-${crypto.randomUUID()}`;
      await redis.set(`register_token:${registerToken}`, email, 'EX', 1800);
      const res = await request.post('/api/auth/register', {
        data: { agreeToTerms: true, registerToken, email, password: pass, name: 'Logout User', phone: '(11) 99999-9999', cpf: VALID_CPF, address: { cep: '01001-000', street: 'X', number: '1', district: 'Y', city: 'Z', state: 'SP' } }
      });
      const headersArr = res.headersArray();
      const setCookies = headersArr.filter(h => h.name.toLowerCase() === 'set-cookie').map(h => h.value);
      const cookiesArr = setCookies.map(c => {
        const parts = c.split(';');
        const [name, value] = parts[0].split('=');
        return { name, value, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
      });
      await page.context().addCookies(cookiesArr);

      // Navigate to /perfil
      await page.goto('/perfil');
      await expect(page).toHaveURL(/\/perfil/);

      // Click the logout button in ProfileSidebar (or mobile one)
      const sairDaConta = page.getByRole('button', { name: /sair da conta/i }).first();
      await expectHydrated(sairDaConta);
      await sairDaConta.click();

      const logoutModal = page.getByTestId('feedback-modal');
      await expect(logoutModal).toBeVisible();
      await expect(logoutModal).toContainText('Quer mesmo sair');
      
      const responsePromise = page.waitForResponse(res => res.url().includes('/api/auth/logout') && res.request().method() === 'POST');
      // The modal confirm button has "Sair da Conta". The sidebar button is also "Sair da Conta".
      await logoutModal.getByRole('button', { name: /sair da conta/i }).click();
      await responsePromise;

      await expect(page).toHaveURL('/');
      const finalCookies = await page.context().cookies();
      expect(finalCookies.find(c => c.name === 'accessToken')).toBeUndefined();
    });
  });
});
