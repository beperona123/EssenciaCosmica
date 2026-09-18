#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract';
import startContract from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/cfa9caced8ab041a1eb261f15b0f2b1446b4f5725c74560b0f76a9c2a22490b7/contract';
import endContract from '../../snapshots/cfa9caced8ab041a1eb261f15b0f2b1446b4f5725c74560b0f76a9c2a22490b7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'PackagingOption',
        column: col('isPlaceholder', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
