#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/48d6af79183741741522b642846490b4af059f0010b7dc903cbebc5ee63a35de/contract';
import startContract from '../../snapshots/48d6af79183741741522b642846490b4af059f0010b7dc903cbebc5ee63a35de/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c9e1e42c29bc4cd27e6b6255d03ab6d883e0e4f52ec8a245e2062d77a1582083/contract';
import endContract from '../../snapshots/c9e1e42c29bc4cd27e6b6255d03ab6d883e0e4f52ec8a245e2062d77a1582083/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'AdminTaskType',
        value: 'PAYMENT_ON_CANCELLED_ORDER',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
