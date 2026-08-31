import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import type { Contract } from './contract';
import _contractJson from './contract.json' with { type: 'json' };

const contractJson = ('default' in _contractJson) ? (_contractJson as any).default : _contractJson;

export const db = postgres<Contract>({
  contractJson,
  url: process.env['DATABASE_URL']!,
});
