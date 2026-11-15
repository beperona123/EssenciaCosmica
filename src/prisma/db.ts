import 'dotenv/config';
import { Pool } from 'pg';
import postgres, { type PostgresOptionsWithContractJson } from '@prisma/orm-postgres/runtime';
import { logError } from '@/lib/log';
import type { Contract } from './contract';
import { createDbPoolConfig } from './poolConfig';
import _contractJson from './contract.json' with { type: 'json' };

const rawContractJson = ('default' in _contractJson) ? (_contractJson as unknown as Record<string, unknown>).default : _contractJson;
// Re-parse into plain objects owned by this realm. JSON-module namespaces can
// arrive frozen or with a foreign prototype (notably under Jest's VM-modules
// loader), which trips the runtime's `isPlainRecord` contract check.
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

const pool = new Pool(createDbPoolConfig(process.env['DATABASE_URL']!));
pool.on('error', (error) => {
  logError('prisma-pool', 'Unexpected idle PostgreSQL client error', error);
});

const baseDb = postgres<Contract>({
  contractJson,
  pg: pool as NonNullable<PostgresOptionsWithContractJson<Contract>['pg']>,
});

let closePromise: Promise<void> | null = null;

export const db: typeof baseDb = new Proxy(baseDb, {
  get(target, prop, receiver) {
    if (prop === 'close') {
      return () => {
        if (!closePromise) {
          closePromise = (async () => {
            await target.close();
            await pool.end();
          })();
        }
        return closePromise;
      };
    }
    const value = Reflect.get(target, prop, receiver);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
