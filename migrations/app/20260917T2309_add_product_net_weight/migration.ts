#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract';
import endContract from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/1a4eddd93de2655a3286babb29cc814135257c73e3f02adc88b2f6b693760d04/contract';
import startContract from '../../snapshots/1a4eddd93de2655a3286babb29cc814135257c73e3f02adc88b2f6b693760d04/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';
import { db } from './db.js';

// Design D2 (product-storefront-net-weight): both the dev and .env.test
// databases are truncated immediately before this migration applies, so
// `check` below finds zero rows in practice and `run` never executes a real
// transform. This closure is still real (not `placeholder(...)`) because
// `db migrate` requires a valid query plan structurally — the fallback copy
// exists only to satisfy that requirement, not because it is expected to
// persist. See `20260916T1719_product_descriptive_fields_required` for the
// precedent this follows.
export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('netWeight', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.dataTransform(db.contract, 'backfill-Product-netWeight', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.netWeight, null)).limit(1),
        run: () => db.sql.public.Product.update({ netWeight: 'A definir' }).where((f, fns) => fns.eq(f.netWeight, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'netWeight' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
