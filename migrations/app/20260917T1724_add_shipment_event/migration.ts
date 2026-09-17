#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/4e8344970314f3dbb1e89a90c05aa5fb6b17c0508dfd1cb8cbe6a60bea089d55/contract';
import endContract from '../../snapshots/4e8344970314f3dbb1e89a90c05aa5fb6b17c0508dfd1cb8cbe6a60bea089d55/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a1e4370a687018e6538ace6172413c47e18015e5bbc02c9c9e5f076b9b4ffaab/contract';
import startContract from '../../snapshots/a1e4370a687018e6538ace6172413c47e18015e5bbc02c9c9e5f076b9b4ffaab/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ShipmentEventSource',
        members: ['WEBHOOK', 'POLL', 'MANUAL', 'SYSTEM'],
      }),
      this.createTable({
        schema: 'public',
        table: 'ShipmentEvent',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('dedupeKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('normalizedStatus', '"ShipmentStatus"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ShipmentStatus' } },
          }),
          col('occurredAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('orderStatusApplied', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('payloadJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('rawCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('receivedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('shipmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', '"ShipmentEventSource"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ShipmentEventSource' } },
          }),
          col('superfreteEvent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ShipmentEvent',
        constraint: 'ShipmentEvent_dedupeKey_key',
        columns: ['dedupeKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ShipmentEvent',
        index: 'ShipmentEvent_shipmentId_idx_e3606ec1',
        columns: ['shipmentId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ShipmentEvent',
        foreignKey: {
          name: 'ShipmentEvent_shipmentId_fkey',
          columns: ['shipmentId'],
          references: { schema: 'public', table: 'Shipment', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
