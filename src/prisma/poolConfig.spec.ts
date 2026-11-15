/**
 * @jest-environment node
 */
import fs from 'node:fs';
import path from 'node:path';
import { createDbPoolConfig, DB_POOL_MAX } from './poolConfig';

describe('database connection pool configuration', () => {
  it('pins pool max size to 8 connections per replica', () => {
    expect(DB_POOL_MAX).toBe(8);
    const config = createDbPoolConfig('postgresql://user:pass@localhost:5432/mydb');
    expect(config).toEqual({
      connectionString: 'postgresql://user:pass@localhost:5432/mydb',
      max: 8,
      connectionTimeoutMillis: 20_000,
      idleTimeoutMillis: 30_000,
    });
  });

  it('wires pg Pool with createDbPoolConfig in src/prisma/db.ts', () => {
    const dbSource = fs.readFileSync(path.join(process.cwd(), 'src/prisma/db.ts'), 'utf8');
    expect(dbSource).toContain('new Pool(createDbPoolConfig(');
    expect(dbSource).toContain('pg: pool');
  });
});
