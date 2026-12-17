import fs from 'node:fs';
import path from 'node:path';

/**
 * Detects drift between the database `npm run dev` talks to and the contract the code was
 * built for. Tests never see this drift: every worktree's test DB is rebuilt from the
 * current contract (`worktree:test-env`), while the owner's `mydb` only moves when someone
 * runs `prisma db migrate` (docs/setup.md, 2026-11-10).
 */

export interface MigrationEdge {
  readonly dir: string;
  readonly from: string | null;
  readonly to: string;
}

export type SchemaCheck =
  | { readonly status: 'ok' }
  | { readonly status: 'behind'; readonly current: string; readonly expected: string; readonly pending: readonly string[] }
  | { readonly status: 'empty'; readonly expected: string; readonly pending: readonly string[] }
  | { readonly status: 'unknown'; readonly current: string; readonly expected: string }
  | { readonly status: 'unreachable'; readonly reason: string };

export function readMigrationEdges(migrationsDir: string): MigrationEdge[] {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(migrationsDir, entry.name, 'migration.json')))
    .map((entry) => {
      const meta = JSON.parse(fs.readFileSync(path.join(migrationsDir, entry.name, 'migration.json'), 'utf8')) as {
        from: string | null;
        to: string;
      };
      return { dir: entry.name, from: meta.from, to: meta.to };
    })
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

/** Migration directories from `from` (null = empty database) to `to`, or null if unreachable. */
export function migrationPath(edges: readonly MigrationEdge[], from: string | null, to: string): string[] | null {
  if (from === to) return [];
  const queue: Array<{ hash: string | null; dirs: string[] }> = [{ hash: from, dirs: [] }];
  const seen = new Set<string | null>([from]);
  while (queue.length > 0) {
    const { hash, dirs } = queue.shift()!;
    for (const edge of edges) {
      if (edge.from !== hash || seen.has(edge.to)) continue;
      const next = [...dirs, edge.dir];
      if (edge.to === to) return next;
      seen.add(edge.to);
      queue.push({ hash: edge.to, dirs: next });
    }
  }
  return null;
}

export function checkSchema(input: {
  readonly marker: string | null;
  readonly expected: string;
  readonly edges: readonly MigrationEdge[];
}): SchemaCheck {
  const { marker, expected, edges } = input;
  if (marker === expected) return { status: 'ok' };
  const pending = migrationPath(edges, marker, expected);
  if (marker === null) return { status: 'empty', expected, pending: pending ?? [] };
  if (pending === null) return { status: 'unknown', current: marker, expected };
  return { status: 'behind', current: marker, expected, pending };
}

const short = (hash: string): string => hash.slice(0, 8);

export function formatSchemaCheck(check: SchemaCheck, database: string): { exitCode: 0 | 1; text: string } {
  switch (check.status) {
    case 'ok':
      return { exitCode: 0, text: `✔ Database schema matches the code (${database}).` };
    case 'unreachable':
      return {
        exitCode: 0,
        text: `⚠ Could not check the database schema (${database}): ${check.reason}. Starting anyway.`,
      };
    case 'behind':
      return {
        exitCode: 1,
        text: [
          `✖ Database schema is behind the code (${database}).`,
          `  database: ${short(check.current)} · code expects: ${short(check.expected)}`,
          `  pending migrations (${check.pending.length}):`,
          ...check.pending.map((dir) => `    - ${dir}`),
          '',
          '  Fix: npm run db:migrate',
          '  (Skip this check once with SKIP_DB_SCHEMA_CHECK=1.)',
        ].join('\n'),
      };
    case 'empty':
      return {
        exitCode: 1,
        text: [
          `✖ Database has no Prisma contract marker (${database}): it was never migrated.`,
          `  ${check.pending.length} migrations to apply.`,
          '',
          '  Fix: npm run db:migrate   (then npm run seed for sample data)',
          '  (Skip this check once with SKIP_DB_SCHEMA_CHECK=1.)',
        ].join('\n'),
      };
    case 'unknown':
      return {
        exitCode: 1,
        text: [
          `✖ Database schema ${short(check.current)} is not on the committed migration graph to ${short(check.expected)} (${database}).`,
          '  It was probably built from another branch with `prisma db update`.',
          '',
          '  Fix (wipes local data): npm run seed:reset',
          '  (Skip this check once with SKIP_DB_SCHEMA_CHECK=1.)',
        ].join('\n'),
      };
  }
}

/** `<db> @ <host:port>` — never the credentials. */
export function describeDatabase(url: string | undefined): string {
  if (!url) return '(DATABASE_URL not set)';
  try {
    const parsed = new URL(url);
    return `${parsed.pathname.replace(/^\//, '')} @ ${parsed.host}`;
  } catch {
    return '(invalid DATABASE_URL)';
  }
}

const MIGRATION_DIR_PATTERN = /^migrations\/app\/(\d{8}T\d{4}_[^/]+)\//;

/**
 * Line for the `pr:gate` summary (pasted into the PR body) when a PR changes the schema,
 * so the owner knows to migrate `mydb` after merging.
 */
export function schemaChangeNotice(changedPaths: readonly string[]): string | null {
  const touchesContract = changedPaths.includes('src/prisma/contract.prisma');
  const migrations = [
    ...new Set(changedPaths.map((p) => MIGRATION_DIR_PATTERN.exec(p)?.[1]).filter((d): d is string => !!d)),
  ].sort();
  if (!touchesContract && migrations.length === 0) return null;
  const which = migrations.length > 0 ? ` (new: ${migrations.map((d) => `\`${d}\``).join(', ')})` : '';
  return `**Owner action after merge:** the database schema changed${which}. Run \`npm run db:migrate\` before \`npm run dev\`.`;
}
