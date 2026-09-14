#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/16b68284a6ef78237085f23dc3b50e2a74aae6791b47350bc41a547593846bee/contract';
import endContract from '../../snapshots/16b68284a6ef78237085f23dc3b50e2a74aae6791b47350bc41a547593846bee/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7ee52fb81fcd8a12812689c98cd2a8dd5b05b581b1d18401982afabfd1058dbc/contract';
import startContract from '../../snapshots/7ee52fb81fcd8a12812689c98cd2a8dd5b05b581b1d18401982afabfd1058dbc/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ShippingQuoteSource',
        members: ['SUPERFRETE_LIVE', 'FLAT_RULE_FALLBACK'],
      }),
      this.createTable({
        schema: 'public',
        table: 'OrderShippingAddress',
        columns: [
          col('cep', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('city', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('complement', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('district', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('recipientCpf', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('recipientName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('recipientPhone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sourceAddressId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('state', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('street', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ShippingQuote',
        columns: [
          col('carrier', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('deliveryDays', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('deliveryRangeMax', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('deliveryRangeMin', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('expiresAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('fromCep', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('insuranceValue', 'numeric(10,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('isEstimated', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('lockedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('packageCount', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('packagesJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('packedHeightMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('packedLengthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('packedWeightGrams', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('packedWidthMm', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('price', 'numeric(10,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('provider', 'text', {
            notNull: true,
            default: lit('superfrete'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('rawResponseJson', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('serviceId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('serviceName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', '"ShippingQuoteSource"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ShippingQuoteSource' } },
          }),
          col('toCep', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('freightEstimated', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('manualHandlingRequired', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('shippingQuoteId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'OrderShippingAddress',
        constraint: 'OrderShippingAddress_orderId_key',
        columns: ['orderId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ShippingQuote',
        constraint: 'ShippingQuote_orderId_key',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Order',
        index: 'Order_shippingQuoteId_idx_018a9cf1',
        columns: ['shippingQuoteId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderShippingAddress',
        index: 'OrderShippingAddress_sourceAddressId_idx_05621e40',
        columns: ['sourceAddressId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderShippingAddress',
        foreignKey: {
          name: 'OrderShippingAddress_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderShippingAddress',
        foreignKey: {
          name: 'OrderShippingAddress_sourceAddressId_fkey',
          columns: ['sourceAddressId'],
          references: { schema: 'public', table: 'Address', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ShippingQuote',
        foreignKey: {
          name: 'ShippingQuote_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Order',
        foreignKey: {
          name: 'Order_shippingQuoteId_fkey',
          columns: ['shippingQuoteId'],
          references: { schema: 'public', table: 'ShippingQuote', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
