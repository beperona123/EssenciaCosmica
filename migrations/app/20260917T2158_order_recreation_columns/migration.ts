#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1a4eddd93de2655a3286babb29cc814135257c73e3f02adc88b2f6b693760d04/contract';
import endContract from '../../snapshots/1a4eddd93de2655a3286babb29cc814135257c73e3f02adc88b2f6b693760d04/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/5f2a8fee7a40e5a32b29dc801657a773f71a421ec71f2ebdacc5f8a3ccf742a7/contract';
import startContract from '../../snapshots/5f2a8fee7a40e5a32b29dc801657a773f71a421ec71f2ebdacc5f8a3ccf742a7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('paidViaRecreation', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('recreatedFromOrderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('replacedByOrderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Order',
        index: 'Order_recreatedFromOrderId_idx_b6b355a1',
        columns: ['recreatedFromOrderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Order',
        index: 'Order_replacedByOrderId_idx_639f6af5',
        columns: ['replacedByOrderId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Order',
        foreignKey: {
          name: 'Order_recreatedFromOrderId_fkey',
          columns: ['recreatedFromOrderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Order',
        foreignKey: {
          name: 'Order_replacedByOrderId_fkey',
          columns: ['replacedByOrderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
