import fs from 'fs';
import path from 'path';

/**
 * Static guard: every Route Handler under src/app/api/admin/** MUST call
 * `requireAdmin` (see spec: "Admin request guard"). The only exceptions are the
 * four session-lifecycle endpoints (admin-auth-mfa spec: "the admin sign-in,
 * refresh and logout routes, which enforce the IP allowlist themselves"):
 *  - request-otp / verify-otp issue the admin session, so no token exists yet;
 *  - refresh is called when the access token has expired, and authenticates with
 *    the `adminRefreshToken` (session row + role check in AuthService);
 *  - logout must succeed with no/expired session ("Admin logout without a
 *    session still succeeds") and only ever clears the caller's own cookies.
 * Because they skip `requireAdmin`, each MUST enforce the IP allowlist itself.
 */
const ADMIN_API_DIR = path.join(process.cwd(), 'src/app/api/admin');

const PUBLIC_BOOTSTRAP_ROUTES = new Set([
  'auth/request-otp/route.ts',
  'auth/verify-otp/route.ts',
  'auth/refresh/route.ts',
  'auth/logout/route.ts',
]);

function collectRouteFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectRouteFiles(full);
    return entry.name === 'route.ts' ? [full] : [];
  });
}

describe('admin API route guard coverage', () => {
  const routeFiles = collectRouteFiles(ADMIN_API_DIR);

  it('finds admin route handlers to check', () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  it.each(routeFiles)('%s calls requireAdmin (or is a documented public bootstrap route)', (file) => {
    const rel = path.relative(ADMIN_API_DIR, file).split(path.sep).join('/');
    const source = fs.readFileSync(file, 'utf8');

    if (PUBLIC_BOOTSTRAP_ROUTES.has(rel)) {
      expect(source).not.toMatch(/requireAdmin/);
      expect(source).toMatch(/isAllowedAdminIp\s*\(/);
      return;
    }

    expect(source).toMatch(/requireAdmin\s*\(/);
  });
});
