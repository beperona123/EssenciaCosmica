/**
 * Static guard for the image pipeline (change `test-gate-image-config-guard`): facts about the
 * repo that a unit spec can pin without a browser or a build. Each function is pure over a
 * directory or a string so it can be tested with a tiny fixture; the repo-wide assertions live
 * in `imageConfigGuard.spec.ts`. Runtime delivery is `test-gate-image-delivery-smoke`.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Per-file budget for raster images under `public/` (outside `tarot/`). */
export const PER_FILE_BUDGET_BYTES = 500 * 1024;
/**
 * Ceiling for everything under `public/` (outside `tarot/`). Set just above the measured total at
 * implementation time (2026-12-06, see PR body); lower it whenever the allowlist below shrinks.
 */
export const PUBLIC_TOTAL_CEILING_BYTES = 27_500_000;

const REASON_SHRINK = 'oversized at 2026-12-06; re-encode needs Visual: check QA. Follow-up: public-image-weight-shrink.';
/**
 * Raster files already over budget. The list can only shrink: the spec fails when an entry no
 * longer exists or is back under budget, and new oversized files are not added here, they fail.
 */
export const OVERSIZED_ALLOWLIST: Record<string, string> = {
  'images/ref_frame_final_mobile.png': `design reference frame, only named in proxy.spec; ${REASON_SHRINK}`,
  'illustrations/snakes_v1.png': `used by FoundersSection; ${REASON_SHRINK}`,
  'images/bernardo_home.jpeg': `used by FoundersSection; ${REASON_SHRINK}`,
  'images/juliana_home.jpeg': `used by FoundersSection; ${REASON_SHRINK}`,
  'images/main_background_with_logo.png': `no reference in src; delete or ${REASON_SHRINK}`,
  'images/bottom_paper_v2.png': `no reference in src; delete or ${REASON_SHRINK}`,
  'images/main_bottom_v2.png': `no reference in src; delete or ${REASON_SHRINK}`,
  'images/ref_frame_final.png': `design reference frame, only named in proxy.spec; ${REASON_SHRINK}`,
  'images/top_paper_v2.png': `no reference in src; delete or ${REASON_SHRINK}`,
  'images/top_paper_v3.png': `no reference in src; delete or ${REASON_SHRINK}`,
};

/**
 * `unoptimized` props and raw `<img>` tags allowed in `src/`, keyed `<file relative to src>#<kind>`.
 * Every entry is deliberate; a new use needs an entry with a reason.
 */
export const IMAGE_ESCAPE_ALLOWLIST: Record<string, { count: number; reason: string }> = {
  'features/checkout/components/CartDrawer.tsx#unoptimized': { count: 1, reason: 'cart thumbnail served from /media (already optimized upload); a host-agnostic URL needs no remotePatterns' },
  'features/checkout/components/CartItemList.tsx#unoptimized': { count: 1, reason: 'cart thumbnail from /media, same as CartDrawer' },
  'features/products/pages/ProductDetailPage.tsx#unoptimized': { count: 2, reason: 'gallery images from /media, per-upload URLs' },
  'features/profile/components/OrderDetailsSection.tsx#unoptimized': { count: 2, reason: 'order item thumbnails from /media' },
  'features/checkout/components/PixPaymentPanel.tsx#img': { count: 2, reason: 'Pix QR code is a data URL; the optimizer cannot process it' },
  'features/admin/components/ProductMediaSection.tsx#img': { count: 1, reason: 'admin preview of a just-uploaded URL with an onError fallback' },
  'features/home/components/HeroPhoto.tsx#img': { count: 1, reason: 'hero <picture> built from getImageProps (art direction), srcSet already optimized' },
};

export const RASTER_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif'];
const LITERAL_EXTENSIONS = ['png', 'jpe?g', 'webp', 'avif', 'gif', 'svg', 'ico'].join('|');
/** Generated email HTML (inline `<img>` in email markup is not Next page rendering). */
const ESCAPE_SCAN_SKIP = ['services/email/templates/compiled/'];
const LITERAL_SKIP_PREFIXES = ['services/tarot/', 'app/tarot/'];

export interface PublicLiteral { file: string; line: number; ref: string }
export interface ImageEscape { file: string; line: number; kind: 'unoptimized' | 'img' }
export interface BudgetOptions { perFileBytes: number; totalBytes: number; allowlist: Record<string, string> }
export interface BudgetResult {
  oversized: { path: string; bytes: number }[];
  staleAllowlist: string[];
  totalBytes: number;
  overTotal: boolean;
}

function walk(dir: string, accept: (rel: string) => boolean, rel = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === '__mocks__') continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(dir, accept, childRel));
    else if (accept(childRel)) out.push(childRel);
  }
  return out;
}

function isSourceFile(rel: string): boolean {
  return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(rel) && !/\.(spec|test)\./.test(rel) && !rel.endsWith('.d.ts');
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** String literals under `src/` that point at `/images|/illustrations|/brand` image files. */
export function collectPublicLiterals(srcDir: string): { literals: PublicLiteral[]; skippedTemplates: number } {
  const literal = new RegExp(`(?<=["'\`(])/(?:images|illustrations|brand)/[\\w@.\\-/]+\\.(?:${LITERAL_EXTENSIONS})(?![\\w])`, 'g');
  const template = /(?<=["'`(])\/(?:images|illustrations|brand)\/[^"'`)\s]*\$\{/g;
  const literals: PublicLiteral[] = [];
  let skippedTemplates = 0;
  const files = walk(srcDir, (rel) => isSourceFile(rel) && !LITERAL_SKIP_PREFIXES.some((p) => rel.startsWith(p)));
  for (const file of files) {
    const text = fs.readFileSync(path.join(srcDir, file), 'utf8');
    for (const m of text.matchAll(literal)) literals.push({ file, line: lineOf(text, m.index ?? 0), ref: m[0] });
    skippedTemplates += [...text.matchAll(template)].length;
  }
  return { literals, skippedTemplates };
}

export function findMissingLiterals(literals: PublicLiteral[], publicDir: string): PublicLiteral[] {
  return literals.filter((l) => !fs.existsSync(path.join(publicDir, l.ref)));
}

/** Per-file and total weight of `public/` (outside `tarot/`), honouring a shrinking allowlist. */
export function checkPublicBudget(publicDir: string, opts: BudgetOptions): BudgetResult {
  const files = walk(publicDir, (rel) => !rel.startsWith('tarot/'));
  const sizes = new Map(files.map((rel) => [rel, fs.statSync(path.join(publicDir, rel)).size]));
  const isRaster = (rel: string) => RASTER_EXTENSIONS.includes(path.extname(rel).toLowerCase());
  const oversized = [...sizes]
    .filter(([rel, bytes]) => isRaster(rel) && bytes > opts.perFileBytes && !(rel in opts.allowlist))
    .map(([rel, bytes]) => ({ path: rel, bytes }));
  const staleAllowlist = Object.keys(opts.allowlist).filter((rel) => {
    const bytes = sizes.get(rel);
    return bytes === undefined || bytes <= opts.perFileBytes;
  });
  const totalBytes = [...sizes.values()].reduce((a, b) => a + b, 0);
  return { oversized, staleAllowlist, totalBytes, overTotal: totalBytes > opts.totalBytes };
}

const WEEK_SECONDS = 604800;

/** Pins the facts of `next.config.ts` `images` that the image optimizer's caching and safety rely on. */
export function checkImagesConfig(images: unknown, env: { production: boolean }): string[] {
  const cfg = (images ?? {}) as { minimumCacheTTL?: unknown; remotePatterns?: unknown; unoptimized?: unknown };
  const problems: string[] = [];
  if (typeof cfg.minimumCacheTTL !== 'number' || cfg.minimumCacheTTL < WEEK_SECONDS) {
    problems.push(`images.minimumCacheTTL must be >= ${WEEK_SECONDS} (got ${String(cfg.minimumCacheTTL)})`);
  }
  const patterns = Array.isArray(cfg.remotePatterns) ? (cfg.remotePatterns as { hostname?: unknown }[]) : [];
  for (const p of patterns) {
    const hostname = typeof p?.hostname === 'string' ? p.hostname : '';
    if (hostname.includes('*')) problems.push(`images.remotePatterns has a wildcard hostname (${hostname})`);
  }
  if (env.production && cfg.unoptimized) problems.push('images.unoptimized must be off in production');
  return problems;
}

function stripComments(text: string): string {
  const blanked = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked.replace(/(^|\s)\/\/.*$/gm, '$1');
}

/** `unoptimized` props and raw `<img>` tags under `src/`, comments and specs excluded. */
export function findImageEscapes(srcDir: string): ImageEscape[] {
  const out: ImageEscape[] = [];
  const files = walk(srcDir, (rel) => isSourceFile(rel) && !ESCAPE_SCAN_SKIP.some((p) => rel.startsWith(p)));
  for (const file of files) {
    const lines = stripComments(fs.readFileSync(path.join(srcDir, file), 'utf8')).split('\n');
    lines.forEach((text, i) => {
      if (/(?<![\w.'"`-])unoptimized(?![\w'"`:-])/.test(text)) out.push({ file, line: i + 1, kind: 'unoptimized' });
      if (/<img\b/.test(text)) out.push({ file, line: i + 1, kind: 'img' });
    });
  }
  return out;
}

export function checkImageEscapeAllowlist(
  uses: ImageEscape[],
  allowlist: Record<string, { count: number; reason: string }>,
): string[] {
  const problems: string[] = [];
  const byKey = new Map<string, ImageEscape[]>();
  for (const u of uses) byKey.set(`${u.file}#${u.kind}`, [...(byKey.get(`${u.file}#${u.kind}`) ?? []), u]);
  for (const [key, found] of byKey) {
    const allowed = allowlist[key]?.count ?? 0;
    if (found.length > allowed) {
      const where = found.map((u) => `${u.file}:${u.line}`).join(', ');
      problems.push(`${key}: ${found.length} use(s), ${allowed} allowed (${where}); add an allowlist entry with a reason or drop it`);
    }
  }
  for (const [key, entry] of Object.entries(allowlist)) {
    const found = byKey.get(key)?.length ?? 0;
    if (found < entry.count) problems.push(`${key}: allowlist expects ${entry.count}, found ${found}; shrink the allowlist`);
  }
  return problems;
}

/** The runner stage must copy `public` and `.next/static`, or `node server.js` serves no assets. */
export function checkDockerfileCopies(dockerfile: string): string[] {
  const lines = dockerfile.split('\n');
  let runner: string[] = [];
  let current: string[] = [];
  let currentName = '';
  const flush = () => {
    if (currentName === 'runner') runner = current;
  };
  for (const line of lines) {
    const from = /^\s*FROM\s+\S+(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from) {
      flush();
      currentName = (from[1] ?? '').toLowerCase();
      current = [];
    } else current.push(line);
  }
  flush();
  const copies = runner.filter((l) => /^\s*COPY\b/i.test(l));
  const problems: string[] = [];
  if (!copies.some((l) => /\s\/app\/public\/?\s/.test(`${l} `))) problems.push('Dockerfile.prod runner stage must COPY /app/public');
  if (!copies.some((l) => /\s\/app\/\.next\/static\/?\s/.test(`${l} `))) problems.push('Dockerfile.prod runner stage must COPY /app/.next/static');
  return problems;
}

/** `sharp` and a glibc linux binary must resolve in the lockfile, or the optimizer degrades. */
export function checkLockfileSharp(lockfile: string): string[] {
  const keys = Object.keys((JSON.parse(lockfile) as { packages?: Record<string, unknown> }).packages ?? {});
  const problems: string[] = [];
  if (!keys.includes('node_modules/sharp')) problems.push('package-lock.json no longer resolves sharp');
  if (!keys.some((k) => /^node_modules\/@img\/sharp-linux-(x64|arm64)$/.test(k))) {
    problems.push('package-lock.json no longer resolves a @img/sharp-linux-* binary');
  }
  return problems;
}

/**
 * Whether a changed repo path can alter what the guard reads: a `public/` asset (not tarot)
 * or a `src/` file that carries an image reference. Jest's import graph cannot
 * see these links (the spec reads them as files), so the gate selects the spec through this.
 * `Dockerfile.prod` is deliberately not listed: prGate.spec pins that a Dockerfile change runs
 * only dockerContext.spec.ts (open gap, see test-edits.md).
 */
export function touchesImageSurface(filePath: string): boolean {
  if (filePath.startsWith('public/')) return !filePath.startsWith('public/tarot/');
  if (!filePath.startsWith('src/') || !isSourceFile(filePath)) return false;
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    return /["'`(]\/(?:images|illustrations|brand)\/|unoptimized|<img\b/.test(text);
  } catch {
    return false;
  }
}
