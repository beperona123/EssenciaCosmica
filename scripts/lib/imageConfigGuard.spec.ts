/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import nextConfig from '../../next.config';
import {
  IMAGE_ESCAPE_ALLOWLIST,
  OVERSIZED_ALLOWLIST,
  PER_FILE_BUDGET_BYTES,
  PUBLIC_TOTAL_CEILING_BYTES,
  checkDockerfileCopies,
  checkImageEscapeAllowlist,
  checkImagesConfig,
  checkLockfileSharp,
  checkPublicBudget,
  collectPublicLiterals,
  findImageEscapes,
  findMissingLiterals,
} from './imageConfigGuard';

const ROOT = path.resolve(__dirname, '..', '..');

function tmpTree(files: Record<string, string | number>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-guard-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === 'number' ? Buffer.alloc(content) : content);
  }
  return dir;
}

describe('public literals (rule 1)', () => {
  it('reports a literal whose file is missing from public/, and accepts one that exists', () => {
    const root = tmpTree({
      'public/images/there.webp': 1,
      'src/a.tsx': `const a = "/images/there.webp"; const b = '/images/gone.png';`,
    });
    const { literals } = collectPublicLiterals(path.join(root, 'src'));
    expect(literals.map((l) => l.ref).sort()).toEqual(['/images/gone.png', '/images/there.webp']);
    const missing = findMissingLiterals(literals, path.join(root, 'public'));
    expect(missing.map((l) => l.ref)).toEqual(['/images/gone.png']);
    expect(missing[0].file).toBe('a.tsx');
    expect(missing[0].line).toBe(1);
  });

  it('finds literals inside url() and template strings without placeholders', () => {
    const root = tmpTree({
      'src/a.ts': 'const s = `url(/brand/x.svg)`; const t = "url(\'/illustrations/y.webp\')";',
    });
    const { literals } = collectPublicLiterals(path.join(root, 'src'));
    expect(literals.map((l) => l.ref).sort()).toEqual(['/brand/x.svg', '/illustrations/y.webp']);
  });

  it('skips specs, tests dirs and tarot, counts template references, and ignores non-image paths', () => {
    const root = tmpTree({
      'src/a.spec.tsx': `"/images/nope.png"`,
      'src/__tests__/b.ts': `"/images/nope.png"`,
      'src/services/tarot/c.ts': `"/images/nope.png"`,
      'src/app/tarot/d.tsx': `"/images/nope.png"`,
      'src/e.ts': 'const a = `/images/${name}.png`; const b = "/images/"; const c = "/media/x.png";',
    });
    const { literals, skippedTemplates } = collectPublicLiterals(path.join(root, 'src'));
    expect(literals).toEqual([]);
    expect(skippedTemplates).toBe(1);
  });
});

describe('public weight budget (rule 2)', () => {
  const opts = { perFileBytes: 100, totalBytes: 1000, allowlist: {} as Record<string, string> };

  it('fails a raster file over the per-file budget, naming it', () => {
    const dir = tmpTree({ 'images/big.png': 101, 'images/ok.png': 100, 'images/huge.svg': 500 });
    const r = checkPublicBudget(dir, opts);
    expect(r.oversized).toEqual([{ path: 'images/big.png', bytes: 101 }]);
  });

  it('exempts allowlisted files but flags allowlist entries that are missing or back under budget', () => {
    const dir = tmpTree({ 'images/big.png': 150, 'images/shrunk.png': 10 });
    const r = checkPublicBudget(dir, {
      ...opts,
      allowlist: { 'images/big.png': 'why', 'images/shrunk.png': 'why', 'images/deleted.png': 'why' },
    });
    expect(r.oversized).toEqual([]);
    expect(r.staleAllowlist.sort()).toEqual(['images/deleted.png', 'images/shrunk.png']);
  });

  it('ignores tarot/ and fails when the total exceeds the ceiling', () => {
    const dir = tmpTree({ 'tarot/card.png': 5000, 'images/a.png': 60, 'brand/b.svg': 60 });
    expect(checkPublicBudget(dir, { ...opts, totalBytes: 200 }).overTotal).toBe(false);
    const r = checkPublicBudget(dir, { ...opts, totalBytes: 100 });
    expect(r.totalBytes).toBe(120);
    expect(r.overTotal).toBe(true);
  });
});

describe('next.config images pin (rule 3)', () => {
  const good = { minimumCacheTTL: 604800 };

  it('accepts the pinned shape', () => {
    expect(checkImagesConfig(good, { production: true })).toEqual([]);
    expect(checkImagesConfig({ ...good, remotePatterns: [{ hostname: 'cdn.example.com' }] }, { production: true })).toEqual([]);
  });

  it('flags a dropped or lowered minimumCacheTTL', () => {
    expect(checkImagesConfig({}, { production: true })).toEqual([expect.stringContaining('minimumCacheTTL')]);
    expect(checkImagesConfig({ minimumCacheTTL: 14400 }, { production: true })).toEqual([expect.stringContaining('minimumCacheTTL')]);
  });

  it('flags a wildcard remotePatterns hostname', () => {
    for (const hostname of ['**', '*.example.com', '**.example.com']) {
      expect(checkImagesConfig({ ...good, remotePatterns: [{ hostname }] }, { production: true })).toEqual([
        expect.stringContaining('remotePatterns'),
      ]);
    }
    expect(checkImagesConfig({ ...good, remotePatterns: [new URL('https://*.example.com/**')] }, { production: true })).toEqual([
      expect.stringContaining('remotePatterns'),
    ]);
  });

  it('flags unoptimized in production only', () => {
    expect(checkImagesConfig({ ...good, unoptimized: true }, { production: true })).toEqual([expect.stringContaining('unoptimized')]);
    expect(checkImagesConfig({ ...good, unoptimized: true }, { production: false })).toEqual([]);
  });
});

describe('unoptimized / raw <img> escapes (rule 4)', () => {
  it('finds the prop and the raw tag, ignoring comments and specs', () => {
    const root = tmpTree({
      'src/a.tsx': [
        '// unoptimized in a comment',
        '/* <img src="x" /> in a block',
        '   comment */',
        '<Image src={u} unoptimized />',
        '<img src={u} />',
      ].join('\n'),
      'src/a.spec.tsx': '<Image unoptimized /><img />',
    });
    const uses = findImageEscapes(path.join(root, 'src'));
    expect(uses.map((u) => [u.file, u.line, u.kind])).toEqual([
      ['a.tsx', 4, 'unoptimized'],
      ['a.tsx', 5, 'img'],
    ]);
  });

  it('fails a new use, an increased count, and a stale allowlist entry', () => {
    const uses = [
      { file: 'a.tsx', line: 4, kind: 'unoptimized' as const },
      { file: 'b.tsx', line: 9, kind: 'img' as const },
      { file: 'b.tsx', line: 12, kind: 'img' as const },
    ];
    expect(checkImageEscapeAllowlist(uses, { 'a.tsx#unoptimized': { count: 1, reason: 'r' }, 'b.tsx#img': { count: 2, reason: 'r' } })).toEqual([]);
    const problems = checkImageEscapeAllowlist(uses, { 'b.tsx#img': { count: 1, reason: 'r' }, 'gone.tsx#img': { count: 1, reason: 'r' } });
    expect(problems.join('\n')).toContain('a.tsx:4');
    expect(problems.join('\n')).toContain('b.tsx');
    expect(problems.join('\n')).toContain('gone.tsx#img');
  });
});

describe('Dockerfile.prod and sharp (rule 5)', () => {
  const dockerfile = [
    'FROM node:22 AS builder',
    'COPY . .',
    'FROM node:22 AS runner',
    'COPY --from=builder --chown=node:node /app/.next/standalone ./',
    'COPY --from=builder --chown=node:node /app/.next/static ./.next/static',
    'COPY --from=builder --chown=node:node /app/public ./public',
  ].join('\n');

  it('accepts a runner stage that copies public and .next/static', () => {
    expect(checkDockerfileCopies(dockerfile)).toEqual([]);
  });

  it('flags a missing public or .next/static COPY in the runner stage', () => {
    expect(checkDockerfileCopies(dockerfile.replace(/.*\/app\/public.*\n?/, ''))).toEqual([expect.stringContaining('public')]);
    expect(checkDockerfileCopies(dockerfile.replace(/.*\.next\/static.*\n/, ''))).toEqual([expect.stringContaining('.next/static')]);
  });

  it('does not count a public COPY that lives only in an earlier stage', () => {
    const early = dockerfile.replace('COPY . .', 'COPY --from=x /app/public ./public').replace(/(FROM node:22 AS runner[\s\S]*)COPY .*\/app\/public.*/, '$1');
    expect(checkDockerfileCopies(early)).toEqual([expect.stringContaining('public')]);
  });

  const lock = (pkgs: string[]) => JSON.stringify({ packages: Object.fromEntries(pkgs.map((p) => [p, {}])) });

  it('requires the lockfile to resolve sharp and a linux binary', () => {
    expect(checkLockfileSharp(lock(['node_modules/sharp', 'node_modules/@img/sharp-linux-x64']))).toEqual([]);
    expect(checkLockfileSharp(lock(['node_modules/@img/sharp-linux-x64']))).toEqual([expect.stringContaining('sharp')]);
    expect(checkLockfileSharp(lock(['node_modules/sharp', 'node_modules/@img/sharp-darwin-arm64']))).toEqual([expect.stringContaining('linux')]);
  });
});

describe('this repository', () => {
  const src = path.join(ROOT, 'src');
  const pub = path.join(ROOT, 'public');

  it('references only public assets that exist', () => {
    const { literals } = collectPublicLiterals(src);
    expect(literals.length).toBeGreaterThan(10);
    const missing = findMissingLiterals(literals, pub);
    expect(missing.map((m) => `${m.file}:${m.line} ${m.ref}`)).toEqual([]);
  });

  it('keeps public/ within the weight budget; the oversized allowlist can only shrink', () => {
    const r = checkPublicBudget(pub, {
      perFileBytes: PER_FILE_BUDGET_BYTES,
      totalBytes: PUBLIC_TOTAL_CEILING_BYTES,
      allowlist: OVERSIZED_ALLOWLIST,
    });
    expect(r.oversized.map((o) => `${o.path} ${o.bytes}`)).toEqual([]);
    expect(r.staleAllowlist).toEqual([]);
    expect(r.overTotal).toBe(false);
  });

  it('pins the next.config images block', () => {
    const saved = { remote: process.env.REMOTE_PREVIEW_MODE, nodeEnv: process.env.NODE_ENV };
    delete process.env.REMOTE_PREVIEW_MODE;
    Object.assign(process.env, { NODE_ENV: 'production' });
    try {
      expect(checkImagesConfig(nextConfig.images, { production: true })).toEqual([]);
    } finally {
      Object.assign(process.env, { NODE_ENV: saved.nodeEnv });
      if (saved.remote !== undefined) process.env.REMOTE_PREVIEW_MODE = saved.remote;
    }
  });

  it('has no unreviewed unoptimized prop or raw <img>', () => {
    const problems = checkImageEscapeAllowlist(findImageEscapes(src), IMAGE_ESCAPE_ALLOWLIST);
    expect(problems).toEqual([]);
  });

  it('ships public and .next/static in the runner image and resolves sharp in the lockfile', () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile.prod'), 'utf8');
    expect(checkDockerfileCopies(dockerfile)).toEqual([]);
    expect(checkLockfileSharp(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))).toEqual([]);
  });
});
