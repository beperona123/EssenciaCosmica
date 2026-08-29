import { test, expect } from './fixtures';
import crypto from 'crypto';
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

test.describe('Profile Page Access Control', () => {
  test('Should return HTTP 307 redirect when accessing /perfil without a token', async ({ page }) => {
    // Navigate without setting any cookies
    const response = await page.goto('/perfil');
    
    // In Next.js middleware, a redirect usually manifests as the final page being /login
    // We expect the URL to be /login
    expect(page.url()).toContain('/login');
  });

  test('Should show error modal when changing password with wrong current password', async ({ page, request }) => {
    const email = `profile-sec-${Date.now()}@test.com`;
    const password = 'StrongPassword123!';
    
    // Register user
    await redis.set(`register_token:mock-token`, email, 'EX', 1800);
    const res = await request.post('/api/auth/register', {
      data: {
        registerToken: 'mock-token',
        email, password, name: 'Profile User', phone: '(11) 99999-9999', cpf: generateValidCPF(),
        address: { cep: '01001-000', street: 'X', number: '1', district: 'Bairro', city: 'Cidade', state: 'SP' }
      }
    });
    const headersArr = res.headersArray();
    const setCookies = headersArr.filter((h: any) => h.name.toLowerCase() === 'set-cookie').map((h: any) => h.value);
    const cookiesArr = setCookies.map((c: any) => {
      const parts = c.split(';');
      const [name, value] = parts[0].split('=');
      return { name, value, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
    });
    await page.context().addCookies(cookiesArr);

    // Go to profile and click security tab
    await page.goto('/perfil');
    await page.getByRole('button', { name: /redefinir senha/i }).click();
    await expect(page.locator('p:has-text("Redefinir Senha")').nth(1)).toBeVisible();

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
