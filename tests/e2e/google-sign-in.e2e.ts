import crypto from 'crypto';
import { test, expect } from './fixtures';
import { signInWithMockGoogle, startGoogleRoundTrip } from './google-oauth';

/** `google-sign-in-feedback`: one button signs in or signs up, and says which happened. */
test.describe('Continuar com o Google', () => {
  test('a new email creates an account and is told so on /completar-perfil, once', async ({ page }) => {
    const email = `google-signin-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@test.com`;

    await signInWithMockGoogle(page, email);

    await expect(page).toHaveURL(/\/completar-perfil/);
    // complete-profile-page-redesign shows this notice inline on the card.
    await expect(page.getByTestId('auth-outcome-inline')).toContainText('Conta criada com o Google');
    // The code is stripped from the URL, so a reload doesn't repeat the notice.
    await expect(page).not.toHaveURL(/auth=/);

    await page.reload();
    await expect(page).toHaveURL(/\/completar-perfil/);
    await expect(page.getByRole('heading', { name: 'Complete seu cadastro' })).toBeVisible();
    await expect(page.getByTestId('auth-outcome-inline')).toHaveCount(0);
  });

  test('/login and /cadastro offer the same button, with the account-creation note', async ({ page }) => {
    for (const path of ['/login', '/cadastro']) {
      await page.goto(path);
      await expect(page.getByRole('link', { name: /continuar com o google/i })).toHaveAttribute('href', '/api/auth/google');
      await expect(page.getByText('Se ainda não tiver conta, ela será criada com seu e-mail do Google.')).toBeVisible();
    }
  });

  test('a cancel on Google is shown on /login', async ({ page }) => {
    const state = await startGoogleRoundTrip(page);
    await page.goto(`/api/auth/google/callback?error=access_denied&state=${state}`);

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId('feedback-modal')).toContainText('Login com o Google cancelado');
  });

  test('a callback with a forged state is refused', async ({ page }) => {
    await startGoogleRoundTrip(page);
    await page.goto('/api/auth/google/callback?code=mock-code&state=forged&mock_email=attacker%40test.com');

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId('feedback-modal')).toContainText('Não foi possível confirmar o login com o Google');
  });
});
