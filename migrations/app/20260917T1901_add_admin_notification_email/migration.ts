#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/4e8344970314f3dbb1e89a90c05aa5fb6b17c0508dfd1cb8cbe6a60bea089d55/contract';
import startContract from '../../snapshots/4e8344970314f3dbb1e89a90c05aa5fb6b17c0508dfd1cb8cbe6a60bea089d55/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/5f2a8fee7a40e5a32b29dc801657a773f71a421ec71f2ebdacc5f8a3ccf742a7/contract';
import endContract from '../../snapshots/5f2a8fee7a40e5a32b29dc801657a773f71a421ec71f2ebdacc5f8a3ccf742a7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'StoreConfig',
        column: col('adminNotificationEmail', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
