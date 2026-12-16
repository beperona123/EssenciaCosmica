import fs from 'node:fs';
import path from 'node:path';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head' | 'options';

export interface DiscoveredRoute {
  readonly file: string;
  readonly openApiPath: string;
  readonly methods: readonly HttpMethod[];
}

const HANDLER_EXPORT_RE =
  /export\s+(?:async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

function walkRouteFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkRouteFiles(full));
    } else if (entry.isFile() && entry.name === 'route.ts') {
      results.push(full);
    }
  }
  return results.sort();
}

export function filePathToOpenApiPath(repoRoot: string, absFile: string): string {
  const rel = path.relative(path.join(repoRoot, 'src', 'app'), absFile).replace(/\\/g, '/');
  const withoutRoute = rel.replace(/\/route\.ts$/, '');
  const openApiPath = `/${withoutRoute}`.replace(/\[([^\]]+)\]/g, '{$1}');
  return openApiPath;
}

export function discoverApiRoutes(repoRoot: string): DiscoveredRoute[] {
  const apiRoot = path.join(repoRoot, 'src', 'app', 'api');
  return walkRouteFiles(apiRoot).map((absFile) => {
    const source = fs.readFileSync(absFile, 'utf8');
    const methods = Array.from(source.matchAll(HANDLER_EXPORT_RE), (m) =>
      m[1].toLowerCase() as HttpMethod,
    );
    return {
      file: path.relative(repoRoot, absFile).replace(/\\/g, '/'),
      openApiPath: filePathToOpenApiPath(repoRoot, absFile),
      methods,
    };
  });
}

export function findUndocumentedOperations(
  repoRoot: string,
  paths: Record<string, Record<string, unknown>>,
): string[] {
  const missing: string[] = [];
  for (const route of discoverApiRoutes(repoRoot)) {
    const pathItem = paths[route.openApiPath];
    for (const method of route.methods) {
      if (!pathItem || !(method in pathItem)) {
        missing.push(`${method.toUpperCase()} ${route.openApiPath} (${route.file})`);
      }
    }
  }
  return missing;
}
