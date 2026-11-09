import fs from 'node:fs';
import path from 'node:path';
import { E2E_TEST_DIR, E2E_TEST_IGNORE, E2E_TEST_MATCH } from '../../playwright.collection';

/**
 * The e2e config collects `*.spec.ts` under tests/. A Jest spec there (bare
 * `describe(` / `it(`, no Playwright `test`) aborts the whole Playwright run
 * with "describe is not defined" before a single e2e test runs.
 */
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? walk(full) : [full];
  });
}

const isJestSpec = (source: string): boolean => /^\s*(describe|it)\(/m.test(source);

describe('playwright.config collection', () => {
  const root = path.resolve(__dirname, '../..');
  const testDir = path.resolve(root, E2E_TEST_DIR);
  const match = E2E_TEST_MATCH;
  const ignores = E2E_TEST_IGNORE;

  const collected = walk(testDir).filter((file) => {
    const rel = path.relative(testDir, file);
    return match.test(file) && !ignores.some((glob) => path.matchesGlob(rel, glob));
  });

  it('collects the e2e specs', () => {
    expect(collected.some((f) => f.endsWith('.e2e.ts'))).toBe(true);
  });

  it('collects no Jest specs', () => {
    const jestSpecs = collected.filter((f) => isJestSpec(fs.readFileSync(f, 'utf8')));
    expect(jestSpecs.map((f) => path.relative(root, f))).toEqual([]);
  });
});
