#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/a1e4370a687018e6538ace6172413c47e18015e5bbc02c9c9e5f076b9b4ffaab/contract';
import endContract from '../../snapshots/a1e4370a687018e6538ace6172413c47e18015e5bbc02c9c9e5f076b9b4ffaab/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract';
import startContract from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'AdminTaskType',
        value: 'PRE_SALE_ITEM_PENDING',
      }),
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'AdminTaskType',
        value: 'PACKAGING_NOT_CONFIRMED',
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ShipmentStatus',
        members: [
          'DRAFT',
          'QUOTE_LOCKED',
          'LABEL_PURCHASED',
          'PRINTED',
          'POSTED',
          'IN_TRANSIT',
          'OUT_FOR_DELIVERY',
          'DELIVERED',
          'UNDELIVERED',
          'RETURNED',
          'CANCELLED',
          'EXPIRED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ShipmentType',
        members: ['ORIGINAL', 'SPLIT', 'REPLACEMENT', 'REDELIVERY'],
      }),
      this.createTable({
        schema: 'public',
        table: 'Shipment',
        columns: [
          col('cancelReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('canceledAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('carrier', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('carrierStatusRaw', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('deliveredAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('dispatchIdempotencyKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('exceptionFlaggedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('expiredAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('fiscalDocumentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('generatedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('insuranceValue', 'numeric(10,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('labelFormat', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('labelUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('packagingConfirmedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('packagingConfirmedByUserId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('postedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('price', 'numeric(10,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('provider', 'text', {
            notNull: true,
            default: lit('superfrete'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('sequence', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('serviceId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('serviceName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('shippingQuoteId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"ShipmentStatus"', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ShipmentStatus' } },
          }),
          col('superfreteCartId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('superfreteOrderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('toCep', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toCity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toComplement', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('toCpf', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('toDistrict', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toNumber', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toPhone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('toState', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toStreet', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('trackingCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('trackingUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"ShipmentType"', {
            notNull: true,
            default: lit('ORIGINAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ShipmentType' } },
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
        table: 'ShipmentPackage',
        columns: [
          col('contentsJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('heightMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('insuranceValue', 'numeric(10,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('lengthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('packagingOptionId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('shipmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('trackingCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('weightGrams', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('widthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Shipment',
        constraint: 'Shipment_superfreteOrderId_key',
        columns: ['superfreteOrderId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Shipment',
        constraint: 'Shipment_dispatchIdempotencyKey_key',
        columns: ['dispatchIdempotencyKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Shipment',
        index: 'Shipment_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ShipmentPackage',
        index: 'ShipmentPackage_shipmentId_idx_e3606ec1',
        columns: ['shipmentId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Shipment',
        foreignKey: {
          name: 'Shipment_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ShipmentPackage',
        foreignKey: {
          name: 'ShipmentPackage_shipmentId_fkey',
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
