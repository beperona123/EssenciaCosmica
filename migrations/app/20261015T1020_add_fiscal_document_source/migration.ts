#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/aeae9196641fd2af0e654ab816282985988a6903762dd5dd9e07a34bfed1e269/contract';
import startContract from '../../snapshots/aeae9196641fd2af0e654ab816282985988a6903762dd5dd9e07a34bfed1e269/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b1e9c563cef080256cd62f9bf1b19158b4ab37f61b4bb8da2188118360bced3f/contract';
import endContract from '../../snapshots/b1e9c563cef080256cd62f9bf1b19158b4ab37f61b4bb8da2188118360bced3f/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FiscalDocumentSource',
        members: ['PROVIDER', 'MANUAL'],
      }),
      this.addColumn({
        schema: 'public',
        table: 'FiscalDocument',
        column: col('source', '"FiscalDocumentSource"', {
          notNull: true,
          default: lit('PROVIDER'),
          codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FiscalDocumentSource' } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
