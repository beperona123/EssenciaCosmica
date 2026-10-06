#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/aeae9196641fd2af0e654ab816282985988a6903762dd5dd9e07a34bfed1e269/contract';
import endContract from '../../snapshots/aeae9196641fd2af0e654ab816282985988a6903762dd5dd9e07a34bfed1e269/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b6cdff1f8026ad75ab42bf54f3c082443d3aeccaa50c0d12f661c55cfb4ea812/contract';
import startContract from '../../snapshots/b6cdff1f8026ad75ab42bf54f3c082443d3aeccaa50c0d12f661c55cfb4ea812/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('pixBrCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('pixBrCodeBase64', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
