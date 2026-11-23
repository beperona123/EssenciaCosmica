/**
 * `error-monitoring` — the Sentry SDK and `src/lib/monitoring` are server-side
 * Node code. The edge proxy and every client component must not reach them
 * through any chain of value imports (a type-only import is erased and does
 * not count).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..', '..');
const SRC = join(ROOT, 'src');
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveFile(specifier: string, from: string): string | undefined {
  const base = specifier.startsWith('@/')
    ? join(SRC, specifier.slice(2))
    : specifier.startsWith('.')
      ? join(from, '..', specifier)
      : undefined;
  if (base === undefined) return undefined;
  if (existsSync(base) && statSync(base).isFile()) return base;
  return EXTENSIONS.map((extension) => base + extension).find((candidate) => existsSync(candidate));
}

/** Specifiers of value imports, re-exports and dynamic imports; `import type` is skipped. */
function valueImports(source: string): string[] {
  const specifiers: string[] = [];
  const pattern = /(?:^|[\s;])(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    if (match[1]) continue;
    specifiers.push(match[2] ?? match[3] ?? match[4]);
  }
  return specifiers;
}

/** Every specifier or file reached from `entry`, following relative and `@/` imports. */
function reach(entry: string): { specifiers: Set<string>; files: Set<string> } {
  const files = new Set<string>();
  const specifiers = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    // A "use server" module is a reference stub in the client bundle: its body and imports never ship.
    if (file !== entry && hasDirective(file, 'use server')) continue;
    for (const specifier of valueImports(readFileSync(file, 'utf8'))) {
      specifiers.add(specifier);
      const next = resolveFile(specifier, file);
      if (next !== undefined) queue.push(next);
    }
  }
  return { specifiers, files };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function hasDirective(file: string, directive: 'use client' | 'use server'): boolean {
  const pattern = new RegExp(`^\\s*(?:\\/\\*[\\s\\S]*?\\*\\/\\s*|\\/\\/[^\\n]*\\n\\s*)*['"]${directive}['"]`);
  return pattern.test(readFileSync(file, 'utf8'));
}

function isClientFile(file: string): boolean {
  return hasDirective(file, 'use client');
}

function offenders(entry: string): string[] {
  const { specifiers, files } = reach(entry);
  const sdk = [...specifiers].filter((specifier) => specifier.startsWith('@sentry/'));
  const monitoring = [...files].filter(
    (file) => file.startsWith(join(SRC, 'lib', 'monitoring')) || file === join(ROOT, 'sentry.server.config.ts'),
  );
  return [...sdk, ...monitoring.map((file) => file.slice(ROOT.length + 1))];
}

describe('server-only monitoring code stays off the edge proxy and the client bundle', () => {
  it('the edge proxy reaches neither @sentry/* nor src/lib/monitoring', () => {
    expect(offenders(join(SRC, 'proxy.ts'))).toEqual([]);
  });

  it('every "use client" file reaches neither @sentry/* nor src/lib/monitoring', () => {
    const clientFiles = sourceFiles(SRC).filter(isClientFile);
    expect(clientFiles.length).toBeGreaterThan(20);

    const reached = clientFiles
      .map((file) => ({ file: file.slice(ROOT.length + 1), found: offenders(file) }))
      .filter(({ found }) => found.length > 0);

    expect(reached).toEqual([]);
  });

  it('the scan sees a real edge: instrumentation-node reaches the monitoring config', () => {
    expect(offenders(join(SRC, 'instrumentation-node.ts')).length).toBeGreaterThan(0);
  });
});
