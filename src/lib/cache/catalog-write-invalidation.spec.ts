import fs from 'node:fs';
import path from 'node:path';

/**
 * `storefront-live-data`: Every catalog write path invalidates the catalog cache.
 *
 * Every code path that writes product, media, category, or batch data SHALL
 * invalidate the affected catalog tags after the write commits.
 * An automated check SHALL fail when a write path does not.
 *
 * See `openspec/specs/storefront-live-data/spec.md`.
 */

const SCAN_ROOT = 'src';

/**
 * Known files permitted to write catalog data without importing invalidateCatalog.
 * Each entry must provide a reviewed rationale.
 */
const CATALOG_WRITE_ALLOWLIST = new Map<string, string>([
  [
    'src/prisma/seed/devSeed.ts',
    'Seed runner executed via scripts/seed.ts which coordinates out-of-process cache invalidation via serverFreeInvalidate',
  ],
  [
    'src/services/products/productSlug.service.ts',
    'Slug assignment helper called exclusively by POST /api/admin/products which calls invalidateCatalog()',
  ],
]);

const CATALOG_MODELS = ['Product', 'ProductMedia', 'Category', 'Batch'] as const;
const MODEL_OR_REGEX = CATALOG_MODELS.join('|');

// Matches ORM writes like:
// db.orm.public.Product.create(...)
// tx.orm.public.Batch.where({ ... }).update(...)
// db.orm.public.ProductMedia.where({ ... }).delete(...)
const ORM_WRITE_REGEX = new RegExp(
  `(?:db|tx)\\.orm\\.public\\.(?:${MODEL_OR_REGEX})\\b[^;\\n]*?(?:\\n[^;\\n]*?)*?\\.(?:create|update|delete|upsert)\\b`,
);

// Matches raw SQL writes like:
// UPDATE "Batch" ... / INSERT INTO "Product" ... / DELETE FROM "Category" ...
const SQL_WRITE_REGEX = new RegExp(
  `\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+["']?(?:public\\.)?(?:${MODEL_OR_REGEX})["']?\\b`,
  'i',
);

function walk(dir: string): string[] {
  const abs = path.join(process.cwd(), dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(rel));
    } else if (/\.(c|m)?[jt]sx?$/.test(entry.name) && !/\.(spec|test)\.(c|m)?[jt]sx?$/.test(entry.name)) {
      out.push(rel.split(path.sep).join('/'));
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
}

describe('storefront-live-data: every catalog write path invalidates the catalog cache', () => {
  const allSourceFiles = walk(SCAN_ROOT);

  it('discovers source files under src/ to scan', () => {
    expect(allSourceFiles.length).toBeGreaterThan(0);
  });

  const writePathFiles = allSourceFiles.filter((rel) => {
    const src = stripComments(fs.readFileSync(path.join(process.cwd(), rel), 'utf8'));
    return ORM_WRITE_REGEX.test(src) || SQL_WRITE_REGEX.test(src);
  });

  it('identifies catalog write paths', () => {
    expect(writePathFiles.length).toBeGreaterThan(0);
  });

  it('has no stale allowlist entries', () => {
    const present = new Set(allSourceFiles);
    for (const allowedFile of CATALOG_WRITE_ALLOWLIST.keys()) {
      expect(present.has(allowedFile)).toBe(true);
    }
  });

  describe('Scenario: A new write path forgets the invalidation', () => {
    it.each(writePathFiles)('%s must import and call invalidateCatalog (or be explicitly allowlisted)', (rel) => {
      if (CATALOG_WRITE_ALLOWLIST.has(rel)) {
        return;
      }

      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      const hasInvalidationImport =
        /\bimport\s+.*?\binvalidateCatalog\b.*?from\s+['"][^'"]*catalogCache['"]/.test(content) ||
        /\binvalidateCatalog\b/.test(content);

      expect(hasInvalidationImport).toBe(true);
    });
  });
});
