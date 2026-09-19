import fs from 'node:fs';
import path from 'node:path';

/**
 * `admin-data-access` conformance check.
 *
 * Admin API route handlers reach the database through the `db.orm` query
 * builder. Raw SQL is allowed only for analytics the builder cannot express
 * (`date_trunc` bucketing, window functions, `SELECT ... FOR UPDATE`), and only
 * when it lives in a `src/services/**` module — never inline in a `route.ts` —
 * using the tagged-template `db.raw.sql` form with bound params, never a
 * `*Unsafe` variant.
 *
 * See `openspec/specs/admin-data-access/spec.md`. Sibling of the
 * `src/app/admin/(dashboard)/page.spec.ts` "Admin UI foundations" guard.
 */

const ROUTE_SCAN_ROOTS = ['src/app/api/admin'];
const UNSAFE_SCAN_ROOTS = ['src/app/api/admin', 'src/services/admin'];

/**
 * Route files permitted to contain raw SQL, by repo-relative path. A documented,
 * reviewed exception goes here with a comment saying why the ORM cannot do it.
 * Starts empty — the intended home for an inexpressible query is a service.
 */
const ROUTE_RAW_SQL_ALLOWLIST = new Set<string>([]);

// Raw-SQL entry points that must not appear in an admin `route.ts`.
const RAW_SQL_IN_ROUTE = [
  { label: 'db.raw', re: /\bdb\.raw\b/ },
  { label: 'a raw `sql` template tag', re: /\bsql`/ },
  { label: '$queryRaw', re: /\$queryRaw/ },
  { label: '$executeRaw', re: /\$executeRaw/ },
];

// Never acceptable with request input, wherever it lives.
const UNSAFE_RAW = /\$(?:queryRaw|executeRaw)Unsafe/;

function walk(dir: string): string[] {
  const abs = path.join(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(rel));
    else if (/\.tsx?$/.test(entry.name) && !/\.(spec|test)\.tsx?$/.test(entry.name)) {
      out.push(rel.split(path.sep).join('/'));
    }
  }
  return out;
}

const routeFiles = ROUTE_SCAN_ROOTS.flatMap(walk).filter((f) => f.endsWith('/route.ts'));
const unsafeScanFiles = [...new Set(UNSAFE_SCAN_ROOTS.flatMap(walk))];

describe('admin-data-access: admin routes use the ORM, not raw SQL', () => {
  it('discovers admin route files to scan', () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  describe.each(routeFiles)('%s', (rel) => {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

    it('contains no raw-SQL entry point (use db.orm; put analytics in a service)', () => {
      if (ROUTE_RAW_SQL_ALLOWLIST.has(rel)) return;
      const hits = RAW_SQL_IN_ROUTE.filter(({ re }) => re.test(src)).map(({ label }) => label);
      expect(hits).toEqual([]);
    });
  });

  it('has no stale allowlist entries', () => {
    const present = new Set(routeFiles);
    expect([...ROUTE_RAW_SQL_ALLOWLIST].filter((f) => !present.has(f))).toEqual([]);
  });
});

describe('admin-data-access: no *Unsafe raw query variants under admin', () => {
  it('discovers admin + admin-service files to scan', () => {
    expect(unsafeScanFiles.length).toBeGreaterThan(0);
  });

  describe.each(unsafeScanFiles)('%s', (rel) => {
    it('does not use $queryRawUnsafe / $executeRawUnsafe', () => {
      expect(fs.readFileSync(path.join(process.cwd(), rel), 'utf8')).not.toMatch(UNSAFE_RAW);
    });
  });
});
