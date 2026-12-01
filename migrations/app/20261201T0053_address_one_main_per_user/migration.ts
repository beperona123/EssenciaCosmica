#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/920f601fc6685514762f36bddf45b9cd082ff126d27b9e18770aebf81cfccaba/contract';
import startContract from '../../snapshots/920f601fc6685514762f36bddf45b9cd082ff126d27b9e18770aebf81cfccaba/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a628055a0ac43a68a0e1aa98cd7c483dd53c495e120483a60ec1645559d8be19/contract';
import endContract from '../../snapshots/a628055a0ac43a68a0e1aa98cd7c483dd53c495e120483a60ec1645559d8be19/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: 'public',
        table: 'Address',
        index: 'Address_userId_main_key_435b9db1',
        columns: ['userId'],
        extras: { where: '("isMain")', unique: true },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
