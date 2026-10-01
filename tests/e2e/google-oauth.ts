import type { Page } from '@playwright/test';

/**
 * Drives a mocked "Continuar com o Google" round trip the way a browser does
 * (`google-sign-in-feedback` D2): start at `/api/auth/google` so the state
 * cookie is set in this browser context, read the `state` the app sends to
 * Google from the redirect, then return to the callback with it.
 * `MOCK_GOOGLE_AUTH` (e2e webServer only) takes the identity from
 * `mock_email` / `mock_name` instead of calling Google.
 */
export async function signInWithMockGoogle(page: Page, email: string, name = 'Google Buyer'): Promise<void> {
  const state = await startGoogleRoundTrip(page);
  const params = new URLSearchParams({ code: 'mock-code', state, mock_email: email, mock_name: name });
  await page.goto(`/api/auth/google/callback?${params}`);
}

/**
 * Starts the round trip and returns the `state` the app sent to Google.
 * `page.request` shares the context's cookie jar, so the state cookie lands in
 * the browser; the redirect is not followed, so nothing reaches Google.
 */
export async function startGoogleRoundTrip(page: Page): Promise<string> {
  const res = await page.request.get('/api/auth/google', { maxRedirects: 0 });
  const location = res.headers()['location'];
  if (!location) throw new Error(`Expected a redirect to Google, got HTTP ${res.status()}.`);
  const state = new URL(location).searchParams.get('state');
  if (!state) throw new Error('The app did not send a state to Google.');
  return state;
}
