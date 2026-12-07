/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  },
};

function writeMap(contents: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-e2e-'));
  const file = path.join(dir, 'e2e-map.json');
  writeFileSync(file, contents);
  return file;
}
const MAP = writeMap(JSON.stringify(FIXTURE_MAP));

function select(files: string[], { event = 'pull_request', map = MAP, root = '.', prTier = false } = {}) {
  const { stderr: _stderr, ...rest } = selectWithStderr(files, { event, map, root, prTier });
  return rest;
}

function selectWithStderr(files: string[], { event = 'pull_request', map = MAP, root = '.', prTier = false } = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, '--map', map, '--root', root, ...(prTier ? ['--pr-tier'] : [])], {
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
  return { status: result.status, mode: out.e2e_mode, files: out.e2e_files, outputs: Object.keys(out), stderr: result.stderr };
}

describe('select-e2e', () => {
  it('selects one area’s tests', () => {
    expect(select(['src/services/shipping/quote.service.ts'])).toEqual({
      status: 0,
      mode: 'selected',
      files: 'tests/e2e/admin-shipping.e2e.ts tests/e2e/orders.e2e.ts',
      outputs: ['e2e_mode', 'e2e_files'],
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
    expect(select(files)).toMatchObject({ mode: 'full', files: '' });
  });

  it.each([
    ['the agent orchestrator', 'scripts/orchestrator/cli.ts'],
    ['the local PR gate', 'scripts/pr-gate.ts'],
    ['the QA dev-server helper', 'scripts/qa-dev.ts'],
  ])('selects nothing for developer tooling: %s', (_name, file) => {
    expect(select([file], { map: path.resolve(__dirname, '../../tests/e2e/e2e-map.json') }).mode).toBe('none');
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

// Rule 5 (ci-minutes-audit): a shared file is resolved through the import graph of a
// throwaway repository, so every case states exactly who imports what.
describe('select-e2e: derived (shared) files', () => {
  const DERIVED_MAP = writeMap(
    JSON.stringify({
      global: ['src/lib/errors.ts', 'src/app/layout.tsx', 'tests/e2e/*.ts'],
      derived: ['src/lib/**', 'src/reusable/**', 'public/**'],
      ignore: ['**/*.spec.ts', 'src/app/design-editor/**'],
      areas: {
        shipping: { paths: ['src/services/shipping/**'], tests: ['tests/e2e/admin-shipping.e2e.ts'] },
        profile: { paths: ['src/features/profile/**'], tests: ['tests/e2e/profile.e2e.ts'] },
      },
    }),
  );
  const repo = (files: Record<string, string>) => {
    const root = mkdtempSync(path.join(tmpdir(), 'select-e2e-repo-'));
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
    return root;
  };
  const derive = (changed: string, files: Record<string, string>) =>
    select([changed], { map: DERIVED_MAP, root: repo(files) });

  it('runs the areas whose files import it, directly or through other shared files', () => {
    expect(
      derive('src/lib/cep.ts', {
        'src/lib/cep.ts': 'export const cep = 1;',
        'src/lib/address.ts': "export * from './cep';",
        'src/services/shipping/quote.ts': "import { cep } from '@/lib/address';",
        'src/features/profile/Form.tsx': "import { cep } from '../../lib/cep';",
      }),
    ).toMatchObject({ mode: 'selected', files: 'tests/e2e/admin-shipping.e2e.ts tests/e2e/profile.e2e.ts' });
  });

  it('runs an e2e spec that imports it', () => {
    expect(
      derive('src/lib/cache.ts', {
        'src/lib/cache.ts': '',
        'tests/e2e/catalog.e2e.ts': "import { x } from '../../src/lib/cache';",
      }),
    ).toMatchObject({ mode: 'selected', files: 'tests/e2e/catalog.e2e.ts' });
  });

  it('runs the full suite when a global file uses it', () => {
    expect(
      derive('src/reusable/Footer.tsx', {
        'src/reusable/Footer.tsx': '',
        'src/app/layout.tsx': "import Footer from '@/reusable/Footer';",
      }).mode,
    ).toBe('full');
  });

  it('runs the full suite when a file the map does not know uses it', () => {
    expect(
      derive('src/lib/cep.ts', {
        'src/lib/cep.ts': '',
        'src/app/(customer)/sobre/page.tsx': "import { cep } from '@/lib/cep';",
      }).mode,
    ).toBe('full');
  });

  it('selects nothing when only unit specs and ignored code use it', () => {
    expect(
      derive('src/lib/cep.ts', {
        'src/lib/cep.ts': '',
        'src/lib/cep.spec.ts': "import { cep } from './cep';",
        'src/app/design-editor/page.tsx': "import { cep } from '@/lib/cep';",
      }).mode,
    ).toBe('none');
  });

  it('resolves a public asset through the files that name its URL', () => {
    expect(
      derive('public/images/box.png', {
        'public/images/box.png': '',
        'src/features/profile/Avatar.tsx': 'const src = "/images/box.png";',
      }),
    ).toMatchObject({ mode: 'selected', files: 'tests/e2e/profile.e2e.ts' });
  });

  it('keeps a global shared file global', () => {
    expect(derive('src/lib/errors.ts', { 'src/lib/errors.ts': '' }).mode).toBe('full');
  });
});

describe('select-e2e: the real map', () => {
  const REAL_MAP = path.resolve(__dirname, '../../tests/e2e/e2e-map.json');
  const real = (file: string) => select([file], { map: REAL_MAP, root: path.resolve(__dirname, '../..') });

  it.each([
    'src/lib/auth/password.ts',
    'src/lib/apiHandler.ts',
    'src/lib/redis.ts',
    'src/lib/errors.ts',
    'src/lib/env.ts',
    'src/proxy.ts',
    'src/prisma/contract.prisma',
    'package.json',
    'next.config.ts',
    'playwright.config.ts',
    'tests/e2e/global-setup.ts',
    '.github/workflows/ci-cd.yml',
  ])('runs the full suite for the truly global %s', (file) => {
    expect(real(file).mode).toBe('full');
  });

  it('resolves a narrow src/lib helper to the areas that use it, not the full suite', () => {
    const result = real('src/lib/cepToState.ts');
    expect(result.mode).toBe('selected');
    expect(result.files).toContain('tests/e2e/admin-shipping.e2e.ts');
  });

  it('treats the map itself as selection data, not a global change', () => {
    expect(real('tests/e2e/e2e-map.json').mode).toBe('none');
  });
});

describe('select-e2e --pr-tier (test-gate-fast-pr-tier)', () => {
  const FALLBACK = ['tests/e2e/auth.e2e.ts', 'tests/e2e/orders.e2e.ts'];
  const TIER_MAP = writeMap(JSON.stringify({ ...FIXTURE_MAP, prFallback: FALLBACK }));
  const tier = (files: string[], map = TIER_MAP) => selectWithStderr(files, { map, prTier: true });

  it('turns a full selection into the PR fallback list, never the whole suite', () => {
    expect(tier(['src/lib/foo.ts'])).toMatchObject({ status: 0, mode: 'fallback', files: FALLBACK.join(' ') });
  });

  it('keeps the changed specs on top of the fallback list', () => {
    expect(tier(['package-lock.json', 'tests/e2e/zeta.e2e.ts'])).toMatchObject({
      mode: 'fallback',
      files: [...FALLBACK, 'tests/e2e/zeta.e2e.ts'].join(' '),
    });
  });

  it('runs a selection as today while it fits in the fallback size plus the changed specs', () => {
    expect(tier(['src/services/shipping/quote.ts'])).toMatchObject({
      mode: 'selected',
      files: 'tests/e2e/admin-shipping.e2e.ts tests/e2e/orders.e2e.ts',
    });
  });

  it('caps a selection larger than the fallback size plus the changed specs at the fallback list', () => {
    expect(tier(['src/services/shipping/quote.ts', 'src/features/profile/Form.tsx'])).toMatchObject({
      mode: 'fallback',
      files: FALLBACK.join(' '),
    });
  });

  it('leaves "none" alone', () => {
    expect(tier(['openspec/x.md'])).toMatchObject({ mode: 'none', files: '' });
  });

  it.each([
    ['missing', MAP],
    ['empty', writeMap(JSON.stringify({ ...FIXTURE_MAP, prFallback: [] }))],
  ])('fails loudly when prFallback is %s', (_label, map) => {
    const result = tier(['src/lib/foo.ts'], map);
    expect(result.status).not.toBe(0);
    expect(result.mode).toBeUndefined();
    expect(result.stderr).toMatch(/prFallback/);
  });

  it('the real map has a fallback list of existing specs: checkout/Pix, auth, admin orders, NF-e and dispatch', () => {
    const REAL_MAP = path.resolve(__dirname, '../../tests/e2e/e2e-map.json');
    const result = select(['next.config.ts'], { map: REAL_MAP, root: path.resolve(__dirname, '../..'), prTier: true });
    expect(result.mode).toBe('fallback');
    expect(result.files.split(' ')).toEqual(
      expect.arrayContaining([
        'tests/e2e/orders.e2e.ts',
        'tests/e2e/pix-expiry.e2e.ts',
        'tests/e2e/auth.e2e.ts',
        'tests/e2e/admin-orders.e2e.ts',
        'tests/e2e/nfe-emission.e2e.ts',
        'tests/e2e/shipment-dispatch.e2e.ts',
      ]),
    );
  });
});
