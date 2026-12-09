#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/053fce94f125ef6a864032455a65f10df11d7b56a32ca090e640d6981c09a683/contract';
import startContract from '../../snapshots/053fce94f125ef6a864032455a65f10df11d7b56a32ca090e640d6981c09a683/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ef4831f348aaf15a5d6b58137f2ad7282c5e44baadf7aea87c32e5c767ecf017/contract';
import endContract from '../../snapshots/ef4831f348aaf15a5d6b58137f2ad7282c5e44baadf7aea87c32e5c767ecf017/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [this.dropColumn({ schema: 'public', table: 'Product', column: 'tarotCard' })];
  }
}

MigrationCLI.run(import.meta.url, M);
