#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/447c68f818d333283244b9cfc446906180d96921e2b3fd69596817fe892d3c34/contract';
import startContract from '../../snapshots/447c68f818d333283244b9cfc446906180d96921e2b3fd69596817fe892d3c34/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/920f601fc6685514762f36bddf45b9cd082ff126d27b9e18770aebf81cfccaba/contract';
import endContract from '../../snapshots/920f601fc6685514762f36bddf45b9cd082ff126d27b9e18770aebf81cfccaba/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'FiscalDocument',
        column: col('buyerNotifiedAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
