#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/25c441339c1788ba921de3492b9f768df7fba08d39ea06206e5ab7e868e2e79b/contract';
import endContract from '../../snapshots/25c441339c1788ba921de3492b9f768df7fba08d39ea06206e5ab7e868e2e79b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a000835f1a1878eb696192c25b7f0f0410df882fc6b92795bbeda2a4b87d2a51/contract';
import startContract from '../../snapshots/a000835f1a1878eb696192c25b7f0f0410df882fc6b92795bbeda2a4b87d2a51/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'PackagingOption',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('emptyWeightGrams', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('innerHeightMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('innerLengthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('innerWidthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('maxWeightGrams', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sortOrder', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PackagingOptionProduct',
        columns: [
          col('fits', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('maxQuantity', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('packagingOptionId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('productId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PackagingOptionProduct',
        index: 'PackagingOptionProduct_packagingOptionId_idx_c2b48ad5',
        columns: ['packagingOptionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PackagingOptionProduct',
        index: 'PackagingOptionProduct_packagingOptionId_productId_idx_1aec3a4d',
        columns: ['packagingOptionId', 'productId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'PackagingOptionProduct',
        index: 'PackagingOptionProduct_productId_idx_5858600a',
        columns: ['productId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PackagingOptionProduct',
        foreignKey: {
          name: 'PackagingOptionProduct_packagingOptionId_fkey',
          columns: ['packagingOptionId'],
          references: { schema: 'public', table: 'PackagingOption', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PackagingOptionProduct',
        foreignKey: {
          name: 'PackagingOptionProduct_productId_fkey',
          columns: ['productId'],
          references: { schema: 'public', table: 'Product', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
