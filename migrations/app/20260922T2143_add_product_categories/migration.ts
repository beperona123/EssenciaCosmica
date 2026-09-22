#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/55dc39eb264edf6633084c738b403dc802e5975e0a9b318961eee617296a3088/contract';
import startContract from '../../snapshots/55dc39eb264edf6633084c738b403dc802e5975e0a9b318961eee617296a3088/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract';
import endContract from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
} from '@prisma/orm-postgres/migration';
import { db } from './db.js';

// Design D1 (product-categories): `Product.categoryId` is a required FK and
// both the dev and .env.test databases are flushed immediately before this
// migration applies (then reseeded), so `check` below finds zero rows in
// practice and `run` never executes a real transform. This closure is still
// real (not `placeholder(...)`) because `db migrate` requires a valid query
// plan structurally. If a leftover product row does exist, it is pointed at a
// category id no row carries, so the `Product_categoryId_fkey` step below
// fails and the whole migration rolls back — a loud signal that the flush was
// skipped, rather than silently inventing a category. See
// `20260917T2309_add_product_net_weight` for the precedent this follows.
const UNFLUSHED_DATABASE_SENTINEL = 'flush-database-before-this-migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropColumn({ schema: 'public', table: 'Product', column: 'category' }),
      this.createTable({
        schema: 'public',
        table: 'Category',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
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
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('categoryId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.dataTransform(db.contract, 'backfill-Product-categoryId', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.categoryId, null)).limit(1),
        run: () => db.sql.public.Product.update({ categoryId: UNFLUSHED_DATABASE_SENTINEL }).where((f, fns) => fns.eq(f.categoryId, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'categoryId' }),
      this.addUnique({
        schema: 'public',
        table: 'Category',
        constraint: 'Category_name_key',
        columns: ['name'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_categoryId_idx_15c304f2',
        columns: ['categoryId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Product',
        foreignKey: {
          name: 'Product_categoryId_fkey',
          columns: ['categoryId'],
          references: { schema: 'public', table: 'Category', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
