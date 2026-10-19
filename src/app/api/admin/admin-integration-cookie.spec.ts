import fs from 'fs';
import path from 'path';

/**
 * Static guard for the integration suite: `requireAdmin` reads the
 * `adminAccessToken` cookie only (admin-auth-mfa: "It SHALL NOT read the storefront
 * `accessToken` cookie"). A suite that mints its admin token with
 * `AuthService.verifyAdminMFA` and then sends it as `accessToken=` gets 403 on every
 * admin route. After admin-session-realm-tokens that silently broke 20 suites, because
 * integration tests were not run in CI at the time.
 */
const INTEGRATION_DIR = path.join(process.cwd(), 'tests/integration');
const ADMIN_TOKEN_SOURCE = /verifyAdminMFA/;
const STOREFRONT_COOKIE = /cookie:\s*`accessToken=/;

describe('integration suites send admin tokens in the admin cookie', () => {
  const files = fs
    .readdirSync(INTEGRATION_DIR)
    .filter((f) => f.endsWith('.integration.ts'))
    .map((f) => ({ f, source: fs.readFileSync(path.join(INTEGRATION_DIR, f), 'utf8') }))
    .filter(({ source }) => ADMIN_TOKEN_SOURCE.test(source) && source.includes('/api/admin/'));

  it('finds integration suites that mint admin tokens', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map(({ f }) => f))('%s requests admin routes with adminAccessToken=', (f) => {
    const source = files.find((x) => x.f === f)!.source;
    expect(source).toMatch(/cookie:\s*`adminAccessToken=/);
    // Mixed suites (customer + admin) may still use `accessToken=` for storefront
    // routes, but only if they also address the admin cookie correctly.
    if (STOREFRONT_COOKIE.test(source)) {
      expect(source).toMatch(/\/api\/orders|\/api\/cart|\/api\/profile/);
    }
  });
});
