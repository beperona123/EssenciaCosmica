import { test, expect } from './fixtures';
import type { APIResponse } from '@playwright/test';
import { db } from '../../src/prisma/db';
import { hashPassword } from '../../src/lib/auth/password';
import crypto from 'crypto';
import { VALID_CPF } from './buyer-fixtures';

function cookiesFrom(res: APIResponse) {
  const setCookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  return setCookies.map((c) => {
    const [name, value] = c.split(';')[0]!.split('=');
    return { name: name!, value: value!, domain: 'localhost', path: '/', httpOnly: c.includes('HttpOnly'), secure: c.includes('Secure') };
  });
}

test.describe('Cookie Consent Banner', () => {
  test('should display banner on first visit and dismiss on Accept All', async ({ page, context }) => {
    // Clear cookies to simulate first visit
    await context.clearCookies();

    // Navigate to homepage
    await page.goto('/');

    // Wait for the dramatic entrance delay (1s)
    // The banner should be visible
    const bannerHeading = page.getByRole('heading', { name: /nós valorizamos sua privacidade/i });
    await expect(bannerHeading).toBeVisible({ timeout: 5000 });

    // Click "Aceitar tudo"
    const acceptAllBtn = page.getByRole('button', { name: /aceitar tudo/i });
    await expect(acceptAllBtn).toBeVisible();
    await acceptAllBtn.click();

    // Banner should disappear
    await expect(bannerHeading).toBeHidden();

    // Verify cookie was set
    const cookies = await context.cookies();
    const consentCookie = cookies.find(c => c.name === 'essenciacosmica_consent');
    expect(consentCookie).toBeDefined();

    if (consentCookie) {
      const state = JSON.parse(decodeURIComponent(consentCookie.value));
      expect(state.policyVersion).toBe('1.0');
      expect(state.categories.analytics).toBe(true);
    }

    // Reload page, banner should NOT appear
    await page.reload();
    // Intentional negative wait: there is no state to observe when the expected outcome is
    // "nothing appears". A first-time visitor's banner shows after 1 s, so 1.5 s after load
    // covers that timer and hydration; `load` alone would not prove hydration ran.
    await page.waitForLoadState('load');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- intentional negative wait, see above
    await page.waitForTimeout(1500);
    await expect(bannerHeading).toBeHidden();
  });

  test('should save preferences when customizing and clicking Salvar preferências', async ({ page, context }) => {
    await context.clearCookies();
    await page.goto('/');

    const bannerHeading = page.getByRole('heading', { name: /nós valorizamos sua privacidade/i });
    await expect(bannerHeading).toBeVisible({ timeout: 5000 });

    // Layer 2 checkboxes start collapsed until "Personalizar" is clicked
    const customizeBtn = page.getByRole('button', { name: /personalizar/i });
    await customizeBtn.click();

    const analyticsCheckbox = page.locator('button[id="analytics-strip"]');
    await expect(analyticsCheckbox).toBeVisible();
    
    // Default is unchecked, we leave it unchecked and save
    const saveBtn = page.getByRole('button', { name: /salvar preferências/i, exact: true });
    await saveBtn.click();

    await expect(bannerHeading).toBeHidden();

    const cookies = await context.cookies();
    const consentCookie = cookies.find(c => c.name === 'essenciacosmica_consent');
    expect(consentCookie).toBeDefined();

    if (consentCookie) {
      const state = JSON.parse(decodeURIComponent(consentCookie.value));
      expect(state.categories.analytics).toBe(false); // Analytics disabled
    }
  });

  test('should save consent to database for logged-in user', async ({ page, context }) => {
    // Opt out of the shared fixture's pre-consented cookie — this test needs
    // the banner to actually appear.
    await context.clearCookies();

    // Create a unique test user
    const email = `consent-test-${Date.now()}@example.com`;
    const password = 'StrongPassword123!';
    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();

    await db.orm.public.User.create({
      id: userId,
      email,
      name: 'Consent Tester',
      cpf: VALID_CPF.replace(/\D/g, ''),
      passwordHash,
      updatedAt: new Date().toISOString(),
    });

    // Authenticate and set cookies via the real login endpoint
    const res = await page.request.post('/api/auth/login', { data: { email, password } });
    expect(res.status()).toBe(200);
    await page.context().addCookies(cookiesFrom(res));

    await page.goto('/');

    // Wait for the banner
    const bannerHeading = page.getByRole('heading', { name: /nós valorizamos sua privacidade/i });
    await expect(bannerHeading).toBeVisible({ timeout: 5000 });

    // Click Accept All
    const acceptAllBtn = page.getByRole('button', { name: /aceitar tudo/i });
    await expect(acceptAllBtn).toBeVisible();
    await acceptAllBtn.click();

    await expect(bannerHeading).toBeHidden();

    // The Server Action writes the log after the banner closes: poll the database for it.
    await expect
      .poll(async () => (await db.orm.public.ConsentLog.where({ userId }).all()).length, { timeout: 10_000 })
      .toBeGreaterThan(0);

    // Check the database for the consent log
    const logs = await db.orm.public.ConsentLog.where({ userId }).all();

    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0].policyVersion).toBe('1.0');
    expect((logs[0].categories as Record<string, unknown>).analytics).toBe(true);
  });
});
