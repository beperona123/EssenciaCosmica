import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// fix-legal-contact-email: the store owns only `lojaessenciacosmica.com.br`. The bare
// `essenciacosmica.com.br` belongs to someone else, so no source file may name it.
const WRONG_DOMAIN = /(@|\/\/|\.)essenciacosmica\.com\.br/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(tsx?|json|md)$/.test(name) ? [path] : [];
  });
}

describe('contact domain guard', () => {
  it('no file in src/ uses a domain the store does not own', () => {
    const self = __filename;
    const offenders = sourceFiles(join(process.cwd(), 'src'))
      .filter((file) => file !== self)
      .filter((file) => WRONG_DOMAIN.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('no shipped file in src/ uses the bare .com domain either', () => {
    const offenders = sourceFiles(join(process.cwd(), 'src'))
      .filter((file) => !/\.spec\.tsx?$/.test(file))
      .filter((file) => /(@|\/\/|\.)essenciacosmica\.com\b/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
