#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract';
import startContract from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b6cdff1f8026ad75ab42bf54f3c082443d3aeccaa50c0d12f661c55cfb4ea812/contract';
import endContract from '../../snapshots/b6cdff1f8026ad75ab42bf54f3c082443d3aeccaa50c0d12f661c55cfb4ea812/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropColumn({ schema: 'public', table: 'StoreConfig', column: 'focusNfeEnvironment' }),
      this.dropColumn({ schema: 'public', table: 'StoreConfig', column: 'nfeAmbiente' }),
      this.dropColumn({ schema: 'public', table: 'StoreConfig', column: 'superFreteEnvironment' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
