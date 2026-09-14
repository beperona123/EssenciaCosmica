#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/25c441339c1788ba921de3492b9f768df7fba08d39ea06206e5ab7e868e2e79b/contract';
import startContract from '../../snapshots/25c441339c1788ba921de3492b9f768df7fba08d39ea06206e5ab7e868e2e79b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/cf0a0093c46499598ad40b290c39603bcaad6856c9febe4b2fb14ca328e505b6/contract';
import endContract from '../../snapshots/cf0a0093c46499598ad40b290c39603bcaad6856c9febe4b2fb14ca328e505b6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'StoreConfig',
        columns: [
          col('bairro', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('cep', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('cnpj', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('complemento', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('concurrentLabelCap', 'int4', {
            notNull: true,
            default: lit(5),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('defaultServiceIds', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('focusNfeEnvironment', 'text', {
            notNull: true,
            default: lit('homologacao'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', {
            notNull: true,
            default: lit('store'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('inscricaoEstadual', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('insuranceDefaultEnabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('logradouro', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('municipio', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('municipioIbge', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('nfeSerie', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('nomeFantasia', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('numero', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('packingFillFactor', 'numeric(4,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 4, scale: 2 } },
          }),
          col('packingMaxBoxes', 'int4', {
            notNull: true,
            default: lit(3),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('razaoSocial', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('regimeTributario', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('singleton', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('superFreteContactEmail', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('superFreteEnvironment', 'text', {
            notNull: true,
            default: lit('sandbox'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('superFreteFromCep', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('superFretePlatformName', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('uf', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamp-string@1', typeParams: { precision: 3 } },
          }),
          col('walletLowBalanceThreshold', 'numeric(10,2)', {
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'StoreConfig',
        constraint: 'StoreConfig_singleton_key',
        columns: ['singleton'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
