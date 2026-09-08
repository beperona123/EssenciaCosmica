import fs from 'node:fs';
import path from 'node:path';

/**
 * `frontend-http-client` conformance: front-end code (client components, hooks,
 * pages under `src/features/**` and `src/app/**`) calls this app's own API with
 * `axios`, never the `fetch` API.
 *
 * Out of scope, and therefore not scanned:
 *   - `src/app/api/**` — Route Handlers; backend code calling external services
 *     (e.g. the Google OAuth token exchange) legitimately uses `fetch`.
 *   - `src/proxy.ts` — middleware; framework-level server-side request handling.
 *   - `*.spec.*` / `__tests__` — tests may stub or drive `fetch` directly.
 *
 * See `openspec/specs/frontend-http-client/spec.md` and
 * `openspec/changes/harden-storefront-frontend/`.
 */

const ROOTS = ['src/features', 'src/app'];
const SKIP_DIR = path.join('src', 'app', 'api');
const FETCH_CALL = /(?<![.\w])fetch\s*\(/;

function walk(dir: string): string[] {
  const abs = path.join(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === SKIP_DIR || entry.name === '__tests__') continue;
      out.push(...walk(rel));
    } else if (/\.tsx?$/.test(entry.name) && !/\.(spec|test)\.tsx?$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

describe('frontend-http-client — no raw fetch in storefront/admin client code', () => {
  const files = ROOTS.flatMap(walk);

  it('scans a non-empty set of files', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('no file calls fetch()', () => {
    const offenders = files.filter((f) =>
      FETCH_CALL.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
