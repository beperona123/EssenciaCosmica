#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/a000835f1a1878eb696192c25b7f0f0410df882fc6b92795bbeda2a4b87d2a51/contract';
import endContract from '../../snapshots/a000835f1a1878eb696192c25b7f0f0410df882fc6b92795bbeda2a4b87d2a51/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/bcccc48275762ee58be40f3a38715a6193224b010cfc0f90cab3c9a94236c74e/contract';
import startContract from '../../snapshots/bcccc48275762ee58be40f3a38715a6193224b010cfc0f90cab3c9a94236c74e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('cfop', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('heightMm', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('lengthMm', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('ncm', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('originCode', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('unidadeComercial', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('weightGrams', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('widthMm', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
