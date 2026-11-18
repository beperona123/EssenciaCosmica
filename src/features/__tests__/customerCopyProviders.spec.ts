import fs from 'fs';
import path from 'path';

// checkout-order-handoff U-04: customer copy never names a provider
// ("Aguardando a confirmação da AbacatePay…"). Comments may; the privacy and
// terms pages must (LGPD lists the processors), so they are outside this scan.
const ROOTS = ['src/features', 'src/reusable'];
const SKIP = [`${path.sep}admin${path.sep}`, `${path.sep}design-editor${path.sep}`, '.spec.', `${path.sep}__tests__${path.sep}`];
const PROVIDERS = /AbacatePay|SuperFrete|Dados ?Jah/i;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Drops comments (block, line, JSX) so only code and copy remain. */
function withoutComments(source: string): string {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('customer copy names no provider', () => {
  it.each(ROOTS)('%s', (root) => {
    const offenders = sourceFiles(path.join(process.cwd(), root))
      .filter((file) => !SKIP.some((part) => file.includes(part)))
      .filter((file) => {
        const code = withoutComments(fs.readFileSync(file, 'utf8'));
        // Only string literals and JSX text: identifiers/imports such as
        // `abacatepay` env names are not customer copy.
        const literals = code.match(/(['"`])(?:\\.|(?!\1).)*\1|>[^<>{}]+</g) ?? [];
        return literals.some((literal) => PROVIDERS.test(literal));
      })
      .map((file) => path.relative(process.cwd(), file));
    expect(offenders).toEqual([]);
  });
});
