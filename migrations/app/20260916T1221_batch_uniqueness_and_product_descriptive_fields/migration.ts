#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/95d627d13fb179f1a0bbbe0670be44ed8f748a60f6c2f55b1b446f98041b814f/contract';
import endContract from '../../snapshots/95d627d13fb179f1a0bbbe0670be44ed8f748a60f6c2f55b1b446f98041b814f/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b8d457950dde2edcdb223bd2412f76b632667a54a5f4346cdddb1ecbab55c4e9/contract';
import startContract from '../../snapshots/b8d457950dde2edcdb223bd2412f76b632667a54a5f4346cdddb1ecbab55c4e9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropIndex({ schema: 'public', table: 'Batch', index: 'Batch_productId_idx_5858600a' }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('aromaNotesJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('compositionInci', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('precautions', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('ritualComplementaryText', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('ritualPhrase', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('ritualPrePhrase', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Batch',
        index: 'Batch_productId_active_presale_key_2d933cb6',
        columns: ['productId'],
        extras: { where: "(status IN ('ACTIVE','PRE_SALE'))", unique: true },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
