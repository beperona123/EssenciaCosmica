import fs from 'fs';
import path from 'path';

function findRouteFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findRouteFiles(abs));
    } else if (entry.name === 'route.ts') {
      results.push(abs);
    }
  }
  return results;
}

describe('API route context typing conformance', () => {
  it('apiHandler uses a generic context parameter without any or eslint-disable comments', () => {
    const handlerPath = path.join(process.cwd(), 'src', 'lib', 'apiHandler.ts');
    const source = fs.readFileSync(handlerPath, 'utf8');
    expect(source).not.toMatch(/@typescript-eslint\/no-explicit-any/);
    expect(source).not.toMatch(/:\s*any\b/);
    expect(source).toMatch(/RouteHandler<\s*C\b/);
  });

  it('no route.ts under src/app/api/** types its context parameter as any', () => {
    const apiRoot = path.join(process.cwd(), 'src', 'app', 'api');
    const routeFiles = findRouteFiles(apiRoot);
    expect(routeFiles.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of routeFiles) {
      const source = fs.readFileSync(file, 'utf8');
      if (/\bcontext\s*\??\s*:\s*any\b/.test(source) || /@typescript-eslint\/no-explicit-any/.test(source)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
