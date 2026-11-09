#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/940bd2af69b9cfbece19ee49f478c0582dc59aa0d0821d4c9aedca75a226888c/contract';
import endContract from '../../snapshots/940bd2af69b9cfbece19ee49f478c0582dc59aa0d0821d4c9aedca75a226888c/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/fe75a7cd9d185c23942bd7ce01e298129d74b7035e603808bc6a12a1c9de53bd/contract';
import startContract from '../../snapshots/fe75a7cd9d185c23942bd7ce01e298129d74b7035e603808bc6a12a1c9de53bd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'StoreConfig',
        column: col('isLaunched', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'StoreConfig',
        column: col('launchedAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
