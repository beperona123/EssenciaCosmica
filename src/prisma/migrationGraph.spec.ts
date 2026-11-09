import fs from 'node:fs';
import path from 'node:path';

/**
 * CI applies migrations to an empty database with `prisma db migrate`, while
 * local worktrees apply the contract with `db update` — so a contract change
 * committed without a planned migration only fails in CI
 * (`MIGRATION.PATH_UNREACHABLE`). This guards that gap offline.
 */
const ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'migrations/app');

interface Edge {
  dir: string;
  from: string | null;
  to: string;
}

function readEdges(): Edge[] {
  return fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(MIGRATIONS_DIR, d.name, 'migration.json')))
    .map((d) => {
      const meta = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, d.name, 'migration.json'), 'utf8')) as {
        from: string | null;
        to: string;
      };
      return { dir: d.name, from: meta.from, to: meta.to };
    });
}

function reachableFromEmpty(edges: readonly Edge[]): Set<string> {
  const reached = new Set<string>();
  const queue = edges.filter((e) => e.from === null).map((e) => e.to);
  while (queue.length > 0) {
    const hash = queue.shift()!;
    if (reached.has(hash)) continue;
    reached.add(hash);
    for (const e of edges) if (e.from === hash) queue.push(e.to);
  }
  return reached;
}

describe('migration graph', () => {
  const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/prisma/contract.json'), 'utf8')) as {
    storage: { storageHash: string };
  };
  const contractHash = contract.storage.storageHash;

  it('reaches the emitted contract from an empty database', () => {
    expect(reachableFromEmpty(readEdges()).has(contractHash)).toBe(true);
  });

  it('keeps the db ref on the emitted contract', () => {
    const ref = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, 'refs/db.json'), 'utf8')) as { hash: string };
    expect(ref.hash).toBe(contractHash);
  });
});
