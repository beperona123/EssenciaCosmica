import fs from 'node:fs';
import path from 'node:path';

/**
 * Every script under `scripts/` must use the typed error classes from
 * `src/lib/errors.ts` (`ValidationError`, `ExternalServiceError`,
 * `InfrastructureError`, etc.) rather than constructing a bare `new Error(`.
 */

const SCRIPTS_ROOT = path.join(process.cwd(), 'scripts');

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) out.push(abs);
  }
  return out;
}

describe('scripts typed errors', () => {
  it('no non-spec file under scripts/**/*.ts constructs a bare Error', () => {
    const offenders = walk(SCRIPTS_ROOT)
      .filter((file) => /\bnew\s+Error\s*\(/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(process.cwd(), file))
      .sort();

    expect(offenders).toEqual([]);
  });
});
