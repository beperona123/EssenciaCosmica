#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/16b68284a6ef78237085f23dc3b50e2a74aae6791b47350bc41a547593846bee/contract';
import startContract from '../../snapshots/16b68284a6ef78237085f23dc3b50e2a74aae6791b47350bc41a547593846bee/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a6e7d6e40c7978779b186db8bf3c69ff5621523c96072369d1859b214bf9e6f4/contract';
import endContract from '../../snapshots/a6e7d6e40c7978779b186db8bf3c69ff5621523c96072369d1859b214bf9e6f4/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AdminTaskStatus',
        members: ['OPEN', 'RESOLVED', 'DISMISSED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AdminTaskType',
        members: [
          'NFE_EMISSION_FAILED',
          'SHIPMENT_QUOTE_FAILED',
          'PACKING_NO_FIT',
          'WALLET_LOW_BALANCE',
          'LABEL_CAP_REACHED',
          'SHIPMENT_EXCEPTION',
          'SHIPMENT_RETURNED',
          'FREIGHT_REESTIMATE_NEEDED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'NfeStatus',
        members: [
          'PENDING',
          'PROCESSING',
          'AUTHORIZED',
          'AUTHORIZATION_ERROR',
          'CANCELLED',
          'DENIED',
          'ERROR',
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'AdminTask',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('detail', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('fiscalDocumentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('resolvedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('resolvedByUserId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('shipmentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"AdminTaskStatus"', {
            notNull: true,
            default: lit('OPEN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AdminTaskStatus' } },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"AdminTaskType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AdminTaskType' } },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'FiscalDocument',
        columns: [
          col('authorizedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('cancelJustificativa', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('cancelledAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('chave', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('danfeS3Key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('danfeUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('emissionRequestedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('focusStatusRaw', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastResponseJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('model', 'int4', {
            notNull: true,
            default: lit(55),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('numero', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('protocolo', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('requestPayloadJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('retryCount', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('sefazMessage', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sefazStatusCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('serie', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"NfeStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'NfeStatus' } },
          }),
          col('supersededById', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('xmlCancelamentoUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('xmlS3Key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('xmlUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'FiscalDocument',
        constraint: 'FiscalDocument_ref_key',
        columns: ['ref'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AdminTask',
        index: 'AdminTask_status_type_idx_8a375436',
        columns: ['status', 'type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'FiscalDocument',
        index: 'FiscalDocument_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'FiscalDocument',
        foreignKey: {
          name: 'FiscalDocument_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
