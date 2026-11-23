#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/8788fe12d060638167a3893a0a34b2d0c6e2c318ce985357bacf803955968849/contract';
import endContract from '../../snapshots/8788fe12d060638167a3893a0a34b2d0c6e2c318ce985357bacf803955968849/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c9e1e42c29bc4cd27e6b6255d03ab6d883e0e4f52ec8a245e2062d77a1582083/contract';
import startContract from '../../snapshots/c9e1e42c29bc4cd27e6b6255d03ab6d883e0e4f52ec8a245e2062d77a1582083/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Address',
        column: col('ibge', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'OrderShippingAddress',
        column: col('ibge', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
