#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/b1e9c563cef080256cd62f9bf1b19158b4ab37f61b4bb8da2188118360bced3f/contract';
import startContract from '../../snapshots/b1e9c563cef080256cd62f9bf1b19158b4ab37f61b4bb8da2188118360bced3f/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/fe75a7cd9d185c23942bd7ce01e298129d74b7035e603808bc6a12a1c9de53bd/contract';
import endContract from '../../snapshots/fe75a7cd9d185c23942bd7ce01e298129d74b7035e603808bc6a12a1c9de53bd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [this.dropIndex({ schema: 'public', table: 'User', index: 'User_cpf_key' })];
  }
}

MigrationCLI.run(import.meta.url, M);
