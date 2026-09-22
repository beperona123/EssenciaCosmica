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

// Matches `from '<mod>'`, `import('<mod>')`, `require('<mod>')` and
// `jest.mock('<mod>'` — exact specifier only, so `@/lib/prismaFoo` is not a hit.
function importsModule(source: string, mod: string): boolean {
  const escaped = mod.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(`(?:from\\s+|import\\(\\s*|require\\(\\s*|jest\\.mock\\(\\s*)['"]${escaped}['"]`).test(source);
}

describe('no legacy Prisma client', () => {
  it('no file under src/, tests/, scripts/ or jest.setup.ts imports the classic Prisma client', () => {
    const offenders = [...ROOTS.flatMap(walk), path.join(process.cwd(), 'jest.setup.ts')]
      .filter((file) => path.relative(process.cwd(), file) !== SELF)
      .flatMap((file) => {
        const source = fs.readFileSync(file, 'utf8');
        return BANNED.filter((mod) => importsModule(source, mod)).map(
          (mod) => `${path.relative(process.cwd(), file)} → ${mod}`,
        );
      });

    expect(offenders).toEqual([]);
  });
});
