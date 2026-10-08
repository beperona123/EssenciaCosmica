/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Guard for tests/e2e/e2e-map.json (openspec e2e-affected-selection): every e2e spec file
// is selectable, every named spec exists, and every glob still matches something. Runs
// `select-e2e.mjs --check`, so the guard and CI share one glob matcher.
const SCRIPT = path.join(__dirname, 'select-e2e.mjs');
const REPO_ROOT = path.resolve(__dirname, '../..');

function check(root: string, map = path.join(root, 'tests/e2e/e2e-map.json')) {
  const result = spawnSync(process.execPath, [SCRIPT, '--check', root, '--map', map], { encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
}

/** A throwaway repo tree: `files` are created empty, `map` is written as the e2e map. */
function fixtureRepo(files: string[], map: object): string {
  const root = mkdtempSync(path.join(tmpdir(), 'e2e-map-'));
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), '');
  }
  mkdirSync(path.join(root, 'tests/e2e'), { recursive: true });
  writeFileSync(path.join(root, 'tests/e2e/e2e-map.json'), JSON.stringify(map));
  return root;
}

const BASE_FILES = ['src/services/shipping/a.ts', 'src/lib/x.ts', 'tests/e2e/a.e2e.ts', 'tests/e2e/b.e2e.ts'];
const VALID_MAP = {
  global: ['src/lib/**'],
  ignore: ['**/*.spec.ts'],
  areas: { shipping: { paths: ['src/services/shipping/**'], tests: ['tests/e2e/a.e2e.ts', 'tests/e2e/b.e2e.ts'] } },
};

describe('tests/e2e/e2e-map.json', () => {
  it('maps every e2e spec in this repository, and every entry is live', () => {
    const result = check(REPO_ROOT);
    expect(result.output).toBe('');
    expect(result.status).toBe(0);
  });
});

describe('select-e2e --check', () => {
  it('passes a complete, live map', () => {
    expect(check(fixtureRepo(BASE_FILES, VALID_MAP)).status).toBe(0);
  });

  it('fails on an e2e spec that no area names', () => {
    const root = fixtureRepo([...BASE_FILES, 'tests/e2e/new.e2e.ts'], VALID_MAP);
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('tests/e2e/new.e2e.ts');
  });

  it('fails on an area naming a spec that does not exist', () => {
    const map = structuredClone(VALID_MAP);
    map.areas.shipping.tests.push('tests/e2e/gone.e2e.ts');
    const result = check(fixtureRepo(BASE_FILES, map));
    expect(result.status).toBe(1);
    expect(result.output).toContain('tests/e2e/gone.e2e.ts');
  });

  it('fails on a glob that matches no file', () => {
    const map = structuredClone(VALID_MAP);
    map.areas.shipping.paths.push('src/services/moved/**');
    const result = check(fixtureRepo(BASE_FILES, map));
    expect(result.status).toBe(1);
    expect(result.output).toContain('src/services/moved/**');
  });
});
