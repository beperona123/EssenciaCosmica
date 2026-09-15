#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/a6e7d6e40c7978779b186db8bf3c69ff5621523c96072369d1859b214bf9e6f4/contract';
import startContract from '../../snapshots/a6e7d6e40c7978779b186db8bf3c69ff5621523c96072369d1859b214bf9e6f4/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b8d457950dde2edcdb223bd2412f76b632667a54a5f4346cdddb1ecbab55c4e9/contract';
import endContract from '../../snapshots/b8d457950dde2edcdb223bd2412f76b632667a54a5f4346cdddb1ecbab55c4e9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'StoreConfig',
        column: col('nfeAmbiente', 'text', {
          notNull: true,
          default: lit('homologacao'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      rawSql({
        id: 'backfill-StoreConfig-nfeAmbiente',
        label: 'Backfill StoreConfig.nfeAmbiente from focusNfeEnvironment',
        operationClass: 'additive',
        target: { family: 'postgres' } as any,
        precheck: [],
        execute: [{ sql: 'UPDATE "public"."StoreConfig" SET "nfeAmbiente" = "focusNfeEnvironment"' }] as any,
        postcheck: [],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
