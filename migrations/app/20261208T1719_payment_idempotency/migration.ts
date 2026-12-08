#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/053fce94f125ef6a864032455a65f10df11d7b56a32ca090e640d6981c09a683/contract';
import endContract from '../../snapshots/053fce94f125ef6a864032455a65f10df11d7b56a32ca090e640d6981c09a683/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a628055a0ac43a68a0e1aa98cd7c483dd53c495e120483a60ec1645559d8be19/contract';
import startContract from '../../snapshots/a628055a0ac43a68a0e1aa98cd7c483dd53c495e120483a60ec1645559d8be19/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IdempotencyKeyState',
        members: ['IN_PROGRESS', 'COMPLETED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'IdempotencyKey',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('requestHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('responseBody', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('responseStatus', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('scope', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('state', '"IdempotencyKeyState"', {
            notNull: true,
            default: lit('IN_PROGRESS'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IdempotencyKeyState' } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PaymentWebhookEvent',
        columns: [
          col('eventId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('eventType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('processedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('receivedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('pixIdempotencyKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'IdempotencyKey',
        index: 'IdempotencyKey_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'IdempotencyKey',
        index: 'IdempotencyKey_userId_scope_key_idx_f10bb9cb',
        columns: ['userId', 'scope', 'key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentWebhookEvent',
        index: 'PaymentWebhookEvent_provider_eventId_idx_ad77d0b8',
        columns: ['provider', 'eventId'],
        extras: { unique: true },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
