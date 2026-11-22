import { test, expect } from './fixtures';

test.describe('Google Authentication Flow', () => {

  test('Should redirect to Google OAuth consent screen when clicking Google login button', async ({ page }) => {
    await page.goto('/login');
    
    const googleButton = page.getByRole('link', { name: /continuar com o google/i });
    await expect(googleButton).toBeVisible();

    // The button acts as an anchor or fires a click to /api/auth/google
    // We can intercept it or just click and check the URL
    // Prevent actual navigation to google.com to avoid network hangs or anti-bot screens
    await page.route('**/accounts.google.com/**', route => route.abort());
    
    // We expect it to try and navigate to google
    let navUrl = '';
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) {
        navUrl = frame.url();
      }
    });

    try {
      await googleButton.click();
    } catch {
      // Ignored due to route abortion
    }

    // The navigation is observed through `framenavigated`; poll it instead of sleeping.
    await expect.poll(() => navUrl).toContain('accounts.google.com');
  });

});
