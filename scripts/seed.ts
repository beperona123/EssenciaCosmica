/**
 * Manual dev/test database seed (`environment-tiers` D6).
 *
 *   npm run seed            # ensures the demo data in .env's DB   (dev: "mydb")
 *   npm run seed:reset      # wipes the demo tables first, then seeds
 *   npm run seed:test       # wipes + seeds .env.test's DB          (test: "testdb")
 *
 * Refuses to run unless APP_ENV is `dev` or `test`: staging owns its own data
 * and production never gets demo data. Without `--reset` it is idempotent —
 * the dev server already runs the same seed on every start. See
 * `src/prisma/seed/devSeed.ts` for what the demo set contains.
 *
 * Does NOT create an admin account — every admin's credentials should be
 * chosen by whoever needs them, not hardcoded here. Use `npm run admin:create`
 * (see DEVENVIRONMENT.md) after seeding. `StoreConfig` is seeded separately
 * (`npm run seed:store-config`).
 */
import 'dotenv/config';
import { assertSeedableTier } from './lib/seed-tier-guard';

const tier = assertSeedableTier('seed');
const reset = process.argv.includes('--reset');

async function main() {
  const { db } = await import('../src/prisma/db');
  const { resetDemoTables, seedDevData } = await import('../src/prisma/seed/devSeed');
  try {
    if (reset) {
      console.log(`Wiping the demo tables (APP_ENV=${tier})…`);
      await resetDemoTables();
    }
    console.log('Seeding database…');
    const created = await seedDevData();

    const { invalidateTagsServerFree, CACHE_TAGS } = await import('../src/lib/cache/serverFreeInvalidate');
    await invalidateTagsServerFree([CACHE_TAGS.CATALOG, 'products']);

    console.log('\nSeed complete (rows created this run; existing rows are left untouched):');
    console.log(`  categories: ${created.categories}`);
    console.log(`  products:   ${created.products}  (with media + 1 ACTIVE batch each)`);
    console.log(`  packaging:  ${created.packaging}`);
    console.log(`  customers:  ${created.customers}`);
    console.log(`  shipping:   ${created.shippingRules} states`);
    console.log('\n  customer login: cliente1@exemplo.com … / Cliente123!');
    console.log('  no admin account seeded — run `npm run admin:create` to create one.');
  } finally {
    const { redis } = await import('../src/lib/redis');
    await redis.quit().catch(() => {});
    await db.close();
  }
}

main().catch((err) => {
  console.error('\nSeed failed:', err);
  process.exitCode = 1;
});
