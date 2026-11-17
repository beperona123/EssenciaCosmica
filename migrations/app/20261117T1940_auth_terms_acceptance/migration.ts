#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/940bd2af69b9cfbece19ee49f478c0582dc59aa0d0821d4c9aedca75a226888c/contract';
import startContract from '../../snapshots/940bd2af69b9cfbece19ee49f478c0582dc59aa0d0821d4c9aedca75a226888c/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f5e5ad52be64d4d7ffef8f9c30a80332e30a6c352e30c81e7b7a9c30d264bc8c/contract';
import endContract from '../../snapshots/f5e5ad52be64d4d7ffef8f9c30a80332e30a6c352e30c81e7b7a9c30d264bc8c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('termsAcceptedAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('termsVersion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
