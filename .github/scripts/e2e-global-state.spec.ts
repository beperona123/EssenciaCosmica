import fs from 'node:fs';
import path from 'node:path';
import { E2E_GLOBAL_STATE_SPECS } from '../../playwright.collection';

/**
 * The e2e suite runs `fullyParallel` against one database and one `next start`, so a spec that
 * writes state other specs read (the StoreConfig singleton, the ShippingRule rows, the launch flag)
 * races them: admin-shipping leaked its R$ 37,90 into a checkout total, and admin-config's sender
 * CEP was overwritten by the specs that PATCH the same row (openspec fix-e2e-shared-state-isolation).
 * Those specs run in their own `workers: 1` Playwright project after the parallel one, listed in
 * `E2E_GLOBAL_STATE_SPECS`. This guard keeps a new spec from touching that state outside it.
 *
 * `seedShippingRule()` (buyer-fixtures) is not a trigger: it writes one constant (SP at 12.00) that
 * every parallel checkout spec expects, so concurrent calls agree; the serial project runs after them.
 */
const root = path.resolve(__dirname, '../..');
const e2eDir = path.join(root, 'tests/e2e');

const GLOBAL_STATE_ACCESS: ReadonlyArray<{ what: string; pattern: RegExp }> = [
  { what: 'writes ShippingRule rows', pattern: /"ShippingRule"|\.ShippingRule\b/ },
  { what: 'writes the StoreConfig singleton', pattern: /"StoreConfig"/ },
  { what: 'flips the launch flag', pattern: /\bsetStoreLaunched\(/ },
  { what: 'calls the config or shipping admin API', pattern: /['"`]\/api\/admin\/(config|shipping)\b/ },
  { what: 'edits config or shipping in the admin UI', pattern: /goto\(\s*['"`]\/admin\/(config|shipping)\b/ },
];

const specs = fs.readdirSync(e2eDir).filter((file) => file.endsWith('.e2e.ts')).sort();
const read = (file: string): string => fs.readFileSync(path.join(e2eDir, file), 'utf8');
const listed = new Set(E2E_GLOBAL_STATE_SPECS);

describe('e2e global-state isolation', () => {
  it('runs every spec that writes shared global state in the serial project', () => {
    const outside = specs
      .filter((file) => !listed.has(file))
      .flatMap((file) =>
        GLOBAL_STATE_ACCESS.filter(({ pattern }) => pattern.test(read(file))).map(({ what }) => `${file}: ${what}`),
      );
    expect(outside).toEqual([]);
  });

  it('lists only specs that exist and that really touch global state', () => {
    const stale = E2E_GLOBAL_STATE_SPECS.filter(
      (file) => !specs.includes(file) || !GLOBAL_STATE_ACCESS.some(({ pattern }) => pattern.test(read(file))),
    );
    expect(stale).toEqual([]);
  });

  it('wires the list into a workers: 1 project that waits for the parallel one', () => {
    const config = fs.readFileSync(path.join(root, 'playwright.config.ts'), 'utf8').replace(/\r\n/g, '\n');
    const parallel = /name: 'chromium',[\s\S]*?\n    \},/.exec(config)?.[0] ?? '';
    const serial = /name: 'global-state',[\s\S]*?\n    \},/.exec(config)?.[0] ?? '';
    expect(parallel).toContain('...E2E_GLOBAL_STATE_TEST_MATCH');
    expect(serial).toContain('testMatch: E2E_GLOBAL_STATE_TEST_MATCH');
    expect(serial).toMatch(/workers: 1\b/);
    expect(serial).toContain("dependencies: ['chromium']");
  });
});
