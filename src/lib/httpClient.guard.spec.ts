import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

/**
 * perf-home-startup-js: axios is no longer in the first-load bundle (AuthProvider stopped importing
 * `@/lib/httpClient` for its side effect). The 401 refresh interceptor must still be on the global
 * axios before any browser call, so every module that loads axios also imports `@/lib/httpClient`:
 * the bundler evaluates it, and installs the interceptor, before that module's code runs.
 */
const SRC = path.join(__dirname, '..');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.spec\.tsx?$/.test(name) ? [full] : [];
  });

const LOADS_AXIOS = /from\s+['"]axios['"]|import\(\s*['"]axios['"]\s*\)/;
const INSTALLS_INTERCEPTOR =
  /import\s+['"]@\/lib\/httpClient['"]|from\s+['"]@\/lib\/httpClient['"]|import\(\s*['"]@\/lib\/httpClient['"]\s*\)/;

describe('axios users install the auth refresh interceptor first', () => {
  it('every module that loads axios also imports @/lib/httpClient', () => {
    const missing = sourceFiles(SRC)
      .filter((file) => !file.endsWith(path.join('lib', 'httpClient.ts')))
      .filter((file) => {
        const code = readFileSync(file, 'utf8');
        return LOADS_AXIOS.test(code) && !INSTALLS_INTERCEPTOR.test(code);
      })
      .map((file) => path.relative(SRC, file));
    expect(missing).toEqual([]);
  });
});
