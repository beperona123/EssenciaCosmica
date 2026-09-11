#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/7ee52fb81fcd8a12812689c98cd2a8dd5b05b581b1d18401982afabfd1058dbc/contract';
import endContract from '../../snapshots/7ee52fb81fcd8a12812689c98cd2a8dd5b05b581b1d18401982afabfd1058dbc/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/cf0a0093c46499598ad40b290c39603bcaad6856c9febe4b2fb14ca328e505b6/contract';
import startContract from '../../snapshots/cf0a0093c46499598ad40b290c39603bcaad6856c9febe4b2fb14ca328e505b6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('paymentExpiresAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('pixChargeId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
