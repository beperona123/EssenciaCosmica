import { test, expect } from './fixtures';
import { prisma } from '../../src/lib/prisma';
import crypto from 'crypto';

test.describe('Google Authentication Flow', () => {

  test('Should redirect to Google OAuth consent screen when clicking Google login button', async ({ page }) => {
    await page.goto('/login');
    
    const googleButton = page.getByRole('button', { name: /login com o google/i });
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
      await page.waitForTimeout(2000); // Give it a bit of time to navigate
    } catch (e) {
      // Ignored due to route abortion
    }

    expect(navUrl).toContain('accounts.google.com');
  });

});
