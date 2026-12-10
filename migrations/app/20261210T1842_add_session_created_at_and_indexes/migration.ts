#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/460a3dc9313170687077c07e0e78242fb443ec38eefcf06e1832c5a81677f5c6/contract';
import endContract from '../../snapshots/460a3dc9313170687077c07e0e78242fb443ec38eefcf06e1832c5a81677f5c6/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ef4831f348aaf15a5d6b58137f2ad7282c5e44baadf7aea87c32e5c767ecf017/contract';
import startContract from '../../snapshots/ef4831f348aaf15a5d6b58137f2ad7282c5e44baadf7aea87c32e5c767ecf017/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Session',
        column: col('createdAt', 'timestamp(3)', {
          notNull: true,
          default: fn('now()'),
          codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
        }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_userId_idx_a489d58a',
        columns: ['userId'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
