import fs from 'node:fs';
import path from 'node:path';
import { buildInternalLoopbackUrl } from './internalLoopbackUrl';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectProductionSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectProductionSourceFiles(fullPath));
      continue;
    }
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) continue;
    if (/\.(spec|test)\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
    results.push(fullPath);
  }
  return results;
}

describe('buildInternalLoopbackUrl', () => {
  const originalPort = process.env.PORT;

  afterEach(() => {
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }
  });

  it('builds a plain-HTTP loopback URL using default port 3000 when PORT is unset', () => {
    delete process.env.PORT;
    expect(buildInternalLoopbackUrl('/api/auth/refresh')).toBe('http://127.0.0.1:3000/api/auth/refresh');
  });

  it('honors process.env.PORT when set', () => {
    process.env.PORT = '8080';
    expect(buildInternalLoopbackUrl('/api/admin/auth/refresh')).toBe('http://127.0.0.1:8080/api/admin/auth/refresh');
  });

  it('normalizes paths without a leading slash and preserves query strings', () => {
    process.env.PORT = '3000';
    expect(buildInternalLoopbackUrl('api/products/desejo?preview=1')).toBe(
      'http://127.0.0.1:3000/api/products/desejo?preview=1',
    );
  });

  it('falls back to 3000 if PORT is invalid', () => {
    process.env.PORT = 'not-a-port';
    expect(buildInternalLoopbackUrl('/api/auth/refresh')).toBe('http://127.0.0.1:3000/api/auth/refresh');
  });
});

describe('codebase-wide guard: no unsafe internal HTTPS self-fetch', () => {
  it('forbids fetch() calls in src/ that build internal URLs from request.url, req.url, nextUrl.origin, publicAppUrl, or https:// loopback', () => {
    const violations: string[] = [];

    // Patterns that recreate the Cloudflare HTTPS -> Railway HTTP ERR_SSL_WRONG_VERSION_NUMBER bug:
    // 1. new URL(<internal path>, request.url | req.url | request.nextUrl.origin | publicAppUrl()) passed to fetch(...)
    // 2. fetch(`${request.nextUrl.origin}/...`) or fetch(`${publicAppUrl()}/...`)
    // 3. fetch('https://127.0.0.1...') or fetch('https://localhost...')
    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      {
        name: 'fetch(new URL(..., request.url / req.url / nextUrl.origin / publicAppUrl))',
        regex:
          /fetch\s*\(\s*new\s+URL\s*\([^)]*,\s*(?:request\.url|req\.url|request\.nextUrl\.origin|req\.nextUrl\.origin|publicAppUrl\s*\(\s*\))\s*\)/g,
      },
      {
        name: 'URL variable from request.url passed to fetch()',
        regex:
          /const\s+(\w+)\s*=\s*new\s+URL\s*\(\s*(?:['"`]\/|[a-zA-Z0-9_]+)\s*,\s*(?:request\.url|req\.url)\s*\)[\s\S]{0,400}?fetch\s*\(\s*\1(?:\.toString\(\))?\b/g,
      },
      {
        name: 'fetch(`${...publicAppUrl()|origin}/...`)',
        regex:
          /fetch\s*\(\s*`\$\{\s*(?:publicAppUrl\s*\(\s*\)|request\.nextUrl\.origin|req\.nextUrl\.origin)\s*\}\//g,
      },
      {
        name: 'fetch("https://127.0.0.1..." | "https://localhost...")',
        regex: /fetch\s*\(\s*['"`]https:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/g,
      },
    ];

    for (const filePath of collectProductionSourceFiles(SRC_ROOT)) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(process.cwd(), filePath);

      for (const { name, regex } of forbiddenPatterns) {
        regex.lastIndex = 0;
        if (regex.test(content)) {
          violations.push(`${rel}: ${name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
