#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9148edb991cb33b335746b889ff4c37861e095b31d99ddeebd2084cfcb2f0250/contract';
import endContract from '../../snapshots/9148edb991cb33b335746b889ff4c37861e095b31d99ddeebd2084cfcb2f0250/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f5e5ad52be64d4d7ffef8f9c30a80332e30a6c352e30c81e7b7a9c30d264bc8c/contract';
import startContract from '../../snapshots/f5e5ad52be64d4d7ffef8f9c30a80332e30a6c352e30c81e7b7a9c30d264bc8c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('slug', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      // Backfill: slugify the name, then -2, -3 ... for products whose base repeats (oldest keeps the plain slug).
      rawSql({
        id: 'backfill-Product-slug',
        label: 'Backfill Product slug from the name',
        operationClass: 'data',
        target: { family: 'postgres' } as any,
        precheck: [],
        execute: [{ description: 'Backfill Product.slug from the name, with -2, -3 ... on repeated names', sql: "WITH base AS (\n  SELECT id,\n    CASE\n      WHEN b = '' THEN 'produto'\n      WHEN b = 'nao-encontrado' THEN 'nao-encontrado-2'\n      WHEN b ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN b || '-2'\n      ELSE b\n    END AS b,\n    \"createdAt\"\n  FROM (\n    SELECT id, \"createdAt\",\n      trim(both '-' from regexp_replace(translate(lower(name), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '-', 'g')) AS b\n    FROM \"Product\"\n  ) t\n), ranked AS (\n  SELECT id, b, row_number() OVER (PARTITION BY b ORDER BY \"createdAt\", id) AS rn FROM base\n)\nUPDATE \"Product\" p SET slug = CASE WHEN r.rn = 1 THEN r.b ELSE r.b || '-' || r.rn END\nFROM ranked r WHERE p.id = r.id AND p.slug IS NULL" }],
        postcheck: [],
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'slug' }),
      this.addUnique({
        schema: 'public',
        table: 'Product',
        constraint: 'Product_slug_key',
        columns: ['slug'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
