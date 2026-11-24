#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/447c68f818d333283244b9cfc446906180d96921e2b3fd69596817fe892d3c34/contract';
import endContract from '../../snapshots/447c68f818d333283244b9cfc446906180d96921e2b3fd69596817fe892d3c34/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/8788fe12d060638167a3893a0a34b2d0c6e2c318ce985357bacf803955968849/contract';
import startContract from '../../snapshots/8788fe12d060638167a3893a0a34b2d0c6e2c318ce985357bacf803955968849/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'NfeSequence',
        columns: [
          col('cnpj', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastNumero', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('serie', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'NfeSequence',
        index: 'NfeSequence_cnpj_serie_idx_fa15a7f4',
        columns: ['cnpj', 'serie'],
        extras: { unique: true },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
