import type { Page } from '@playwright/test';

/**
 * Drives a mocked "Continuar com o Google" round trip the way a browser does
 * (`google-sign-in-feedback` D2): start at `/api/auth/google` so the state
 * cookie is set, read the `state` sent to Google (the request to
 * accounts.google.com is intercepted, never reaching the network), then return
 * to the callback with it. `MOCK_GOOGLE_AUTH` (e2e webServer only) takes the
 * identity from `mock_email` / `mock_name` instead of calling Google.
 */
export async function signInWithMockGoogle(page: Page, email: string, name = 'Google Buyer'): Promise<void> {
  const state = await startGoogleRoundTrip(page);
  const params = new URLSearchParams({ code: 'mock-code', state, mock_email: email, mock_name: name });
  await page.goto(`/api/auth/google/callback?${params}`);
}

/** Starts the round trip and returns the `state` the app sent to Google. */
export async function startGoogleRoundTrip(page: Page): Promise<string> {
  let state = '';
  await page.route('https://accounts.google.com/**', (route) => {
    state = new URL(route.request().url()).searchParams.get('state') ?? '';
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google (intercepted)</p>' });
  });
  await page.goto('/api/auth/google');
  await page.unroute('https://accounts.google.com/**');
  if (!state) throw new Error('The app did not send a state to Google.');
  return state;
}
