import fs from 'fs';
import path from 'path';

/**
 * Static guard: every Route Handler under src/app/api/admin/** MUST call
 * `requireAdmin` (see spec: "Admin request guard"). The only exceptions are the
 * two pre-auth bootstrap endpoints that issue the admin session in the first
 * place — they cannot require an admin token to run.
 */
const ADMIN_API_DIR = path.join(process.cwd(), 'src/app/api/admin');

const PUBLIC_BOOTSTRAP_ROUTES = new Set([
  'auth/request-otp/route.ts',
  'auth/verify-otp/route.ts',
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
      return;
    }

    expect(source).toMatch(/requireAdmin\s*\(/);
  });
});
