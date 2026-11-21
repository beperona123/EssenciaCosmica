#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/48d6af79183741741522b642846490b4af059f0010b7dc903cbebc5ee63a35de/contract';
import endContract from '../../snapshots/48d6af79183741741522b642846490b4af059f0010b7dc903cbebc5ee63a35de/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9148edb991cb33b335746b889ff4c37861e095b31d99ddeebd2084cfcb2f0250/contract';
import startContract from '../../snapshots/9148edb991cb33b335746b889ff4c37861e095b31d99ddeebd2084cfcb2f0250/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'AdminTaskType',
        value: 'BATCH_RESTOCK_BLOCKED',
      }),
      this.addColumn({
        schema: 'public',
        table: 'Batch',
        column: col('autoSoldOutAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
