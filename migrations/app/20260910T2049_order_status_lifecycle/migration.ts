#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/57a85d7b181f5202857afe10856ffc5d4205c470f4c2b1c4a85ec7c76ac97005/contract';
import startContract from '../../snapshots/57a85d7b181f5202857afe10856ffc5d4205c470f4c2b1c4a85ec7c76ac97005/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/bcccc48275762ee58be40f3a38715a6193224b010cfc0f90cab3c9a94236c74e/contract';
import endContract from '../../snapshots/bcccc48275762ee58be40f3a38715a6193224b010cfc0f90cab3c9a94236c74e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, rawSql } from '@prisma/orm-postgres/migration';
import { db } from './db.js';
const startContractUnwrapped = JSON.parse(JSON.stringify(('default' in startContract) ? (startContract as any).default : startContract));
const endContractUnwrapped = JSON.parse(JSON.stringify(('default' in endContract) ? (endContract as any).default : endContract));

// Inject schema: 'public' to bypass the dataTransform validation error
if (endContractUnwrapped?.storage?.namespaces?.['public']) {
  endContractUnwrapped.storage.namespaces['public'].schema = 'public';
}
if (startContractUnwrapped?.storage?.namespaces?.['public']) {
  startContractUnwrapped.storage.namespaces['public'].schema = 'public';
}

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContractUnwrapped;
  override readonly endContractJson = endContractUnwrapped;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'OrderStatus',
        members: [
          'AWAITING_PAYMENT',
          'SEPARATING',
          'PAYMENT_APPROVED',
          'SHIPPED',
          'DELIVERED',
          'CANCELLED',
          'REPLACED',
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('cancellationReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('cancelledAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('postedAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'OrderStatusHistory',
        column: col('actor', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'OrderStatusHistory',
        column: col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      rawSql({
        id: 'alter-Order-status',
        label: 'Alter Order status',
        operationClass: 'additive',
        target: { family: 'postgres' } as any,
        precheck: [],
        execute: [{ sql: 'ALTER TABLE "Order" ALTER COLUMN "status" TYPE "OrderStatus" USING (CASE WHEN status::text = \'PRODUCING\' THEN \'SEPARATING\' ELSE status::text END)::"OrderStatus"' }] as any,
        postcheck: [],
      }),
      rawSql({
        id: 'alter-OrderStatusHistory-status',
        label: 'Alter OrderStatusHistory status',
        operationClass: 'additive',
        target: { family: 'postgres' } as any,
        precheck: [],
        execute: [{ sql: 'ALTER TABLE "OrderStatusHistory" ALTER COLUMN "status" TYPE "OrderStatus" USING (CASE WHEN status::text = \'PRODUCING\' THEN \'SEPARATING\' ELSE status::text END)::"OrderStatus"' }] as any,
        postcheck: [],
      }),
    ];
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  MigrationCLI.run(import.meta.url, M).catch(e => {
    console.error(e.stack);
    process.exit(1);
  });
}
