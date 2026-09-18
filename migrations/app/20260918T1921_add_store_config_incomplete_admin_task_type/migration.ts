#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6225b67eaf1840cb80cd6c249276da4ea647ff2bf9fc4a0fee2304b592819091/contract';
import endContract from '../../snapshots/6225b67eaf1840cb80cd6c249276da4ea647ff2bf9fc4a0fee2304b592819091/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/cfa9caced8ab041a1eb261f15b0f2b1446b4f5725c74560b0f76a9c2a22490b7/contract';
import startContract from '../../snapshots/cfa9caced8ab041a1eb261f15b0f2b1446b4f5725c74560b0f76a9c2a22490b7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'AdminTaskType',
        value: 'STORE_CONFIG_INCOMPLETE',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
