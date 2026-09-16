#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/95d627d13fb179f1a0bbbe0670be44ed8f748a60f6c2f55b1b446f98041b814f/contract';
import startContract from '../../snapshots/95d627d13fb179f1a0bbbe0670be44ed8f748a60f6c2f55b1b446f98041b814f/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract';
import endContract from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';
import { db } from './db.js';

// Design D3 (product-content-completeness): both the dev and .env.test
// databases are truncated immediately before this migration applies, so
// every `check` below finds zero rows in practice and `run` never executes
// a real transform. These closures are still real (not `placeholder(...)`)
// because `db migrate` requires a valid query plan structurally — the
// fallback copy exists only to satisfy that requirement, not because it is
// expected to persist.
//
// `this.dataTransform` renders each closure's query plan against the exact
// contract object passed as its first argument — that contract must be the
// fully-deserialized form (real `PostgresSchema` namespace instances, not
// raw JSON), same as what `db.sql`/`db.orm` build against internally. `db`
// (from `./db.js`) exposes that deserialized contract as `db.contract`, so
// we pass that instead of the raw `endContract` JSON import.
export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dataTransform(db.contract, 'handle-nulls-Product-aromaNotesJson', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.aromaNotesJson, null)).limit(1),
        run: () => db.sql.public.Product.update({ aromaNotesJson: [] }).where((f, fns) => fns.eq(f.aromaNotesJson, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'aromaNotesJson' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-compositionInci', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.compositionInci, null)).limit(1),
        run: () => db.sql.public.Product.update({ compositionInci: 'Composição a definir.' }).where((f, fns) => fns.eq(f.compositionInci, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'compositionInci' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-ingredients', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.ingredients, null)).limit(1),
        run: () => db.sql.public.Product.update({ ingredients: 'Composição a definir.' }).where((f, fns) => fns.eq(f.ingredients, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'ingredients' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-precautions', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.precautions, null)).limit(1),
        run: () => db.sql.public.Product.update({ precautions: 'Precauções a definir.' }).where((f, fns) => fns.eq(f.precautions, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'precautions' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-ritualComplementaryText', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.ritualComplementaryText, null)).limit(1),
        run: () => db.sql.public.Product.update({ ritualComplementaryText: 'Texto complementar a definir.' }).where((f, fns) => fns.eq(f.ritualComplementaryText, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'ritualComplementaryText' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-ritualGuidance', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.ritualGuidance, null)).limit(1),
        run: () => db.sql.public.Product.update({ ritualGuidance: 'Modo de uso a definir.' }).where((f, fns) => fns.eq(f.ritualGuidance, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'ritualGuidance' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-ritualPhrase', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.ritualPhrase, null)).limit(1),
        run: () => db.sql.public.Product.update({ ritualPhrase: 'Frase a definir.' }).where((f, fns) => fns.eq(f.ritualPhrase, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'ritualPhrase' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-ritualPrePhrase', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.ritualPrePhrase, null)).limit(1),
        run: () => db.sql.public.Product.update({ ritualPrePhrase: 'Introdução a definir.' }).where((f, fns) => fns.eq(f.ritualPrePhrase, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'ritualPrePhrase' }),
      this.dataTransform(db.contract, 'handle-nulls-Product-volume', {
        check: () => db.sql.public.Product.select('id').where((f, fns) => fns.eq(f.volume, null)).limit(1),
        run: () => db.sql.public.Product.update({ volume: 'A definir' }).where((f, fns) => fns.eq(f.volume, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'volume' }),
    ];
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  MigrationCLI.run(import.meta.url, M).catch(e => {
    console.error(e.stack);
    process.exit(1);
  });
}
