import fs from 'node:fs';
import path from 'node:path';

/**
 * `test-suite-integrity` conformance check.
 *
 * A unit spec (`src/**\/*.spec.ts(x)`) must never leave a real Redis or Postgres
 * connection open behind it. Unlike `admin-no-raw-sql.spec.ts` (a same-file
 * regex scan — good enough there because the forbidden tokens are always
 * written directly in the offending file), the bug this check exists for
 * (`src/lib/auth/jwt.spec.ts` leaking a real `ioredis` connection and hanging
 * the whole suite) was reached two hops away, with no mention of "redis"
 * anywhere in the spec file's own text — so this check walks each spec's
 * *transitive* import graph, not just its own source.
 *
 * See `openspec/specs/test-suite-integrity/spec.md`. Sibling of
 * `admin-no-raw-sql.spec.ts` and `src/app/admin/(dashboard)/page.spec.ts`.
 *
 * A module `jest.setup.ts` itself mocks (`jest.config.ts`'s `setupFiles`, which
 * Jest applies to every unit test file, not just the ones that mock it again
 * locally — e.g. `@/actions/authActions`) counts as mocked everywhere, the
 * same as a spec's own `jest.mock(...)` call. Without this, the walk would
 * "discover" a leak through, say, `@/actions/authActions`'s *real*
 * implementation (which does reach `@/lib/redis`, via `jwt.ts`) in a spec that
 * only ever sees the globally-mocked stub — a false positive, not a bug.
 */

const SRC_ROOT = path.join(process.cwd(), 'src');
const JEST_SETUP_FILE = path.join(process.cwd(), 'jest.setup.ts');

/**
 * Modules that construct a real external-service client. A spec's import
 * graph reaching one of these without mocking it is a violation. Explicit and
 * reviewer-extended, same shape as `admin-no-raw-sql.spec.ts`'s
 * `ROUTE_RAW_SQL_ALLOWLIST` — not auto-discovered. `src/prisma/db.ts` is the
 * Prisma Next runtime client (`db.orm`/`db.sql`) — an ESM-only module Jest's
 * CJS loader can't require, so reaching it unmocked fails the whole suite
 * loudly rather than leaking a connection quietly, same risk class as the
 * other two.
 */
const WATCHED_MODULES = ['src/lib/redis.ts', 'src/lib/prisma.ts', 'src/prisma/db.ts'];

// Same exclusion as jest.config.ts's `testPathIgnorePatterns` for the unit
// suite: tests/e2e and tests/integration live outside `src/` entirely (not
// reached by this walk), so only the "tarot" substring match applies here.
const EXCLUDED_PATH_SUBSTRING = 'tarot';

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (/\.tsx?$/.test(entry.name)) out.push(abs);
  }
  return out;
}

const allSourceFiles = walk(SRC_ROOT);
const specFiles = allSourceFiles.filter(
  (f) => /\.spec\.tsx?$/.test(f) && !f.includes(EXCLUDED_PATH_SUBSTRING),
);
const watchedModuleAbsPaths = new Set(WATCHED_MODULES.map((m) => path.join(process.cwd(), m)));

/** Resolves an import/require specifier to an absolute file path, or `null` for a node_modules (bare) specifier or one that can't be found on disk. */
function resolveSpecifier(specifier: string, fromDir: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) {
    base = path.join(SRC_ROOT, specifier.slice(2));
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = path.join(fromDir, specifier);
  } else {
    return null; // bare specifier — node_modules, not part of this app's graph
  }
  const candidates = [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx'), base];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

// `(?!\s+type\s)` excludes whole-declaration `import type {...} from` /
// `export type {...} from` — fully erased at compile time, no runtime import
// at all — while still matching an inline type modifier on one specifier
// (`import { type Foo, Bar } from '...'`), which does still emit a runtime
// import (`Bar`).
const IMPORT_RE = /(?:^|\s)(?:import|export)(?!\s+type\s)(?:[^'"]*?)from\s+(['"])([^'"]+)\1/g;
const REQUIRE_RE = /require\(\s*(['"])([^'"]+)\1\s*\)/g;
const JEST_MOCK_RE = /jest\.mock\(\s*(['"])([^'"]+)\1/g;

function extractSpecifiers(src: string, re: RegExp): string[] {
  return [...src.matchAll(re)].map((m) => m[2]!);
}

function extractMockedAbsPaths(src: string, fromDir: string): Set<string> {
  return new Set(
    extractSpecifiers(src, JEST_MOCK_RE)
      .map((specifier) => resolveSpecifier(specifier, fromDir))
      .filter((p): p is string => p !== null),
  );
}

const globalMockedAbsPaths = fs.existsSync(JEST_SETUP_FILE)
  ? extractMockedAbsPaths(fs.readFileSync(JEST_SETUP_FILE, 'utf8'), path.dirname(JEST_SETUP_FILE))
  : new Set<string>();

/** The watched modules this one spec file's import graph reaches without mocking them, if any. */
function findUnmockedWatchedModules(specAbsPath: string): string[] {
  const specSrc = fs.readFileSync(specAbsPath, 'utf8');
  const specDir = path.dirname(specAbsPath);

  const mockedAbsPaths = new Set([
    ...globalMockedAbsPaths,
    ...extractMockedAbsPaths(specSrc, specDir),
  ]);

  const violations = new Set<string>();
  const visited = new Set<string>([specAbsPath]);
  const queue: string[] = [specAbsPath];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentSrc = current === specAbsPath ? specSrc : fs.readFileSync(current, 'utf8');
    const currentDir = path.dirname(current);
    const specifiers = [
      ...extractSpecifiers(currentSrc, IMPORT_RE),
      ...extractSpecifiers(currentSrc, REQUIRE_RE),
    ];

    for (const specifier of specifiers) {
      const resolved = resolveSpecifier(specifier, currentDir);
      if (!resolved || visited.has(resolved)) continue;
      visited.add(resolved);

      // Jest's module registry serves the mock to every importer for the
      // rest of this spec file's run, however deeply nested — whatever the
      // real module would itself import never executes for real. Don't
      // descend past it.
      if (mockedAbsPaths.has(resolved)) continue;

      if (watchedModuleAbsPaths.has(resolved)) {
        violations.add(path.relative(process.cwd(), resolved).split(path.sep).join('/'));
        continue; // no further imports of a watched module matter here
      }

      queue.push(resolved);
    }
  }

  return [...violations];
}

describe('test-suite-integrity: no unmocked real client in a unit spec\'s import graph', () => {
  it('discovers unit spec files to scan', () => {
    expect(specFiles.length).toBeGreaterThan(0);
  });

  it('every watched module exists on disk (no stale entry)', () => {
    for (const abs of watchedModuleAbsPaths) {
      expect(fs.existsSync(abs)).toBe(true);
    }
  });

  describe.each(specFiles.map((f) => path.relative(process.cwd(), f).split(path.sep).join('/')))(
    '%s',
    (rel) => {
      it('never reaches @/lib/redis, @/lib/prisma, or @/prisma/db without mocking it', () => {
        const violations = findUnmockedWatchedModules(path.join(process.cwd(), rel));
        expect(violations).toEqual([]);
      });
    },
  );
});
