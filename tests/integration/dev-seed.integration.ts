import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { db } from '@/prisma/db';
import { seedDevData } from '@/prisma/seed/devSeed';

/**
 * `environment-tiers` "Demo data is seeded only in dev, idempotently". Runs
 * against the test database (`.env.test`), never the dev one.
 *
 * `setup.ts` truncates users/addresses/shipping rules before each test, but
 * not the catalog tables the seed also owns — cleared here, before and after each test
 * (before `setup.ts` closes the client), so seeded names can't collide with other suites.
 */
async function clearCatalog(): Promise<void> {
  await db.runtime().execute(
    db.raw.sql`TRUNCATE TABLE "Category", "Product", "PackagingOption" CASCADE`.affectedCount().build(),
  );
}

async function counts() {
  const [categories, products, batches, media, packaging, rules, users, addresses] = await Promise.all([
    db.orm.public.Category.all(),
    db.orm.public.Product.all(),
    db.orm.public.Batch.all(),
    db.orm.public.ProductMedia.all(),
    db.orm.public.PackagingOption.all(),
    db.orm.public.ShippingRule.all(),
    db.orm.public.User.all(),
    db.orm.public.Address.all(),
  ]);
  return {
    categories: categories.length,
    products: products.length,
    batches: batches.length,
    media: media.length,
    packaging: packaging.length,
    rules: rules.length,
    users: users.length,
    addresses: addresses.length,
  };
}

beforeEach(clearCatalog);
afterEach(clearCatalog);

describe('seedDevData (DB integration)', () => {
  it('seeds the full demo set into an empty database', async () => {
    await seedDevData();

    expect(await counts()).toEqual({
      categories: 3,
      products: 3,
      batches: 3,
      media: 24,
      packaging: 3,
      rules: 27,
      users: 10,
      addresses: 10,
    });
  });

  it('a second run creates no duplicates and leaves developer edits and rows untouched', async () => {
    await seedDevData();
    const before = await counts();

    await db.orm.public.ShippingRule.where({ state: 'SP' }).update({ price: '1.23' });
    const [batch] = await db.orm.public.Batch.all();
    await db.orm.public.Batch.where({ id: batch!.id }).update({ availableQuantity: 7 });
    await db.orm.public.Category.create({
      id: crypto.randomUUID(),
      name: 'Categoria do dev',
      isActive: true,
      sortOrder: 99,
      updatedAt: new Date(),
    });

    await seedDevData();

    expect(await counts()).toEqual({ ...before, categories: before.categories + 1 });
    expect(String((await db.orm.public.ShippingRule.where({ state: 'SP' }).first())?.price)).toBe('1.23');
    expect((await db.orm.public.Batch.where({ id: batch!.id }).first())?.availableQuantity).toBe(7);
    expect(await db.orm.public.Category.where({ name: 'Categoria do dev' }).first()).toBeTruthy();
  });

  it('creates an already-launched StoreConfig in OFFLINE_DEMO=1 only when missing', async () => {
    const prevAppEnv = process.env.APP_ENV;
    const prevOffline = process.env.OFFLINE_DEMO;
    try {
      await db.runtime().execute(db.raw.sql`TRUNCATE TABLE "StoreConfig" CASCADE`.affectedCount().build());
      process.env.APP_ENV = 'dev';
      process.env.OFFLINE_DEMO = '1';

      await seedDevData();
      const first = await db.orm.public.StoreConfig.first({ id: 'store' });
      expect(first?.isLaunched).toBe(true);

      await db.orm.public.StoreConfig.where({ id: 'store' }).update({ isLaunched: false });
      await seedDevData();
      const second = await db.orm.public.StoreConfig.first({ id: 'store' });
      expect(second?.isLaunched).toBe(false);
    } finally {
      process.env.APP_ENV = prevAppEnv;
      if (prevOffline === undefined) delete process.env.OFFLINE_DEMO;
      else process.env.OFFLINE_DEMO = prevOffline;
      await db.runtime().execute(db.raw.sql`TRUNCATE TABLE "StoreConfig" CASCADE`.affectedCount().build());
    }
  });
});

describe('manual seed commands refuse to run outside dev/test', () => {
  const root = process.cwd();

  function run(script: string, appEnv: string, args: string[] = []) {
    return spawnSync('npx', ['tsx', script, ...args], {
      cwd: root,
      // DATABASE_URL stays the test database's: even a broken guard can't touch dev.
      env: { ...process.env, APP_ENV: appEnv },
      encoding: 'utf8',
      timeout: 60_000,
    });
  }

  it.each([
    ['scripts/seed.ts', 'production'],
    ['scripts/seed.ts', 'staging'],
    ['scripts/seed-store-config.ts', 'production'],
    ['scripts/seed-store-config.ts', 'staging'],
  ])('%s exits non-zero with APP_ENV=%s before touching the database', async (script, tier) => {
    const result = run(script, tier, ['--reset']);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('APP_ENV');
    expect(await counts()).toMatchObject({ categories: 0, products: 0, users: 0 });
    expect(await db.orm.public.StoreConfig.all()).toHaveLength(0);
  }, 90_000);
});
