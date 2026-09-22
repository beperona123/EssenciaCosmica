import fs from 'fs';
import path from 'path';

/**
 * The classic Prisma 7 client (`@prisma/client` + `@prisma/adapter-pg`, wrapped
 * by the former `src/lib/prisma.ts`) needs a `prisma generate` step whose source
 * schema no longer exists — it only ever worked from a stale generated copy left
 * in the devcontainer's persistent `node_modules` volume, so a clean `npm ci`
 * (CI, a fresh container) couldn't run the suite. All data access goes through
 * Prisma Next (`@/prisma/db`). This check keeps the old client from coming back.
 */

const ROOTS = ['src', 'tests', 'scripts'].map((dir) => path.join(process.cwd(), dir));
const BANNED = ['@prisma/client', '@prisma/adapter-pg', '@/lib/prisma'];
const SELF = path.join('src', 'lib', 'test-infra', 'no-legacy-prisma-client.spec.ts');

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (/\.(c|m)?[jt]sx?$/.test(entry.name)) out.push(abs);
  }
  return out;
}

const LEGACY_CLIENT_FILE = path.join(process.cwd(), 'src', 'lib', 'prisma');
const IMPORT_SPECIFIER = /(?:from\s+|import\(\s*|require\(\s*|jest\.mock\(\s*)['"]([^'"]+)['"]/g;

// Every `from '<spec>'`, `import('<spec>')`, `require('<spec>')` and
// `jest.mock('<spec>'` in the file. A relative specifier counts when it resolves to
// `src/lib/prisma` (e.g. `../../src/lib/prisma` from tests/e2e), and `@/lib/prisma`
// counts via the alias — exact matches only, so `@/lib/prismaFoo` is not a hit.
function bannedImports(file: string, source: string): string[] {
  return [...source.matchAll(IMPORT_SPECIFIER)]
    .map((match) => match[1])
    .filter((spec) => {
      if (BANNED.includes(spec)) return true;
      if (!spec.startsWith('.')) return false;
      const resolved = path.resolve(path.dirname(file), spec).replace(/\.(c|m)?[jt]sx?$/, '');
      return resolved === LEGACY_CLIENT_FILE;
    });
}

describe('no legacy Prisma client', () => {
  it('no file under src/, tests/, scripts/ or jest.setup.ts imports the classic Prisma client', () => {
    const offenders = [...ROOTS.flatMap(walk), path.join(process.cwd(), 'jest.setup.ts')]
      .filter((file) => path.relative(process.cwd(), file) !== SELF)
      .flatMap((file) => {
        const source = fs.readFileSync(file, 'utf8');
        return bannedImports(file, source).map((spec) => `${path.relative(process.cwd(), file)} → ${spec}`);
      });

    expect(offenders).toEqual([]);
  });
});
