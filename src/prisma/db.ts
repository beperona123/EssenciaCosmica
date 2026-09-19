import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import type { Contract } from './contract';
import _contractJson from './contract.json' with { type: 'json' };

const rawContractJson = ('default' in _contractJson) ? (_contractJson as unknown as Record<string, unknown>).default : _contractJson;
// Re-parse into plain objects owned by this realm. JSON-module namespaces can
// arrive frozen or with a foreign prototype (notably under Jest's VM-modules
// loader), which trips the runtime's `isPlainRecord` contract check.
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

export const db = postgres<Contract>({
  contractJson,
  url: process.env['DATABASE_URL']!,
});
