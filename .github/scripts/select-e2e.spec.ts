/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Runs the real selection script on a fixture map, the way the `changes` job does:
// changed files on stdin, the event in EVENT_NAME, `$GITHUB_OUTPUT` lines on stdout.
const SCRIPT = path.join(__dirname, 'select-e2e.mjs');

const FIXTURE_MAP = {
  global: ['src/lib/**', 'package-lock.json', 'tests/e2e/*.ts'],
  ignore: ['**/*.spec.ts', 'openspec/**'],
  areas: {
    shipping: {
      paths: ['src/services/shipping/**', 'src/app/admin/(dashboard)/shipping/**'],
      tests: ['tests/e2e/admin-shipping.e2e.ts', 'tests/e2e/orders.e2e.ts'],
    },
    profile: {
      paths: ['src/features/profile/**'],
      tests: ['tests/e2e/profile.e2e.ts', 'tests/e2e/orders.e2e.ts'],
    },
    many: {
      paths: ['src/features/many/**'],
      tests: Array.from({ length: 13 }, (_, i) => `tests/e2e/m${i}.e2e.ts`),
    },
  },
};

function writeMap(contents: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-e2e-'));
  const file = path.join(dir, 'e2e-map.json');
  writeFileSync(file, contents);
  return file;
}
const MAP = writeMap(JSON.stringify(FIXTURE_MAP));

function select(files: string[], { event = 'pull_request', map = MAP } = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, '--map', map], {
    input: files.join('\n') + '\n',
    env: { ...process.env, EVENT_NAME: event },
    encoding: 'utf8',
  });
  const out = Object.fromEntries(
    result.stdout
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
  return { status: result.status, mode: out.e2e_mode, files: out.e2e_files, shards: out.e2e_shards };
}

describe('select-e2e', () => {
  it('selects one area’s tests on one shard', () => {
    expect(select(['src/services/shipping/quote.service.ts'])).toEqual({
      status: 0,
      mode: 'selected',
      files: 'tests/e2e/admin-shipping.e2e.ts tests/e2e/orders.e2e.ts',
      shards: '[1]',
    });
  });

  it('matches route-group directories literally', () => {
    expect(select(['src/app/admin/(dashboard)/shipping/page.tsx']).mode).toBe('selected');
  });

  it('takes the union of several areas, without duplicates', () => {
    const r = select(['src/services/shipping/a.ts', 'src/features/profile/b.tsx']);
    expect(r.mode).toBe('selected');
    expect(r.files).toBe('tests/e2e/admin-shipping.e2e.ts tests/e2e/orders.e2e.ts tests/e2e/profile.e2e.ts');
  });

  it('runs a changed e2e spec file itself, even though tests/e2e/*.ts is global', () => {
    expect(select(['tests/e2e/profile.e2e.ts'])).toMatchObject({
      mode: 'selected',
      files: 'tests/e2e/profile.e2e.ts',
    });
  });

  it.each([
    ['a global file', ['src/lib/errors.ts']],
    ['an e2e helper', ['tests/e2e/fixtures.ts']],
    ['an unmapped application file', ['src/services/unknown/x.ts']],
    ['a global file next to a mapped one', ['src/services/shipping/a.ts', 'package-lock.json']],
  ])('runs the full suite for %s', (_name, files) => {
    expect(select(files)).toMatchObject({ mode: 'full', files: '', shards: '[1,2]' });
  });

  it('selects nothing when only ignored files changed', () => {
    expect(select(['src/services/shipping/quote.service.spec.ts', 'openspec/changes/x/tasks.md'])).toMatchObject({
      mode: 'none',
      files: '',
    });
  });

  it('ignores a unit spec even inside a global directory', () => {
    expect(select(['src/lib/cpf.spec.ts']).mode).toBe('none');
    expect(select(['src/lib/cpf.spec.ts', 'src/services/shipping/a.ts']).mode).toBe('selected');
  });

  it('treats an empty change list as unknown (full suite)', () => {
    expect(select([]).mode).toBe('full');
  });

  it('uses 2 shards above 12 selected files', () => {
    expect(select(['src/features/many/x.ts']).shards).toBe('[1,2]');
  });

  it.each(['push', 'workflow_dispatch', 'schedule'])('always runs the full suite on %s', (event) => {
    expect(select(['src/services/shipping/a.ts'], { event }).mode).toBe('full');
  });

  it.each([
    ['a missing map', '/nonexistent/e2e-map.json'],
    ['invalid JSON', writeMap('{ not json')],
    ['a map without areas', writeMap('{"global": []}')],
  ])('falls back to the full suite on %s', (_name, map) => {
    expect(select(['src/services/shipping/a.ts'], { map })).toMatchObject({ status: 0, mode: 'full' });
  });
});
