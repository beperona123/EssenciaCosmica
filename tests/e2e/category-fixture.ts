import crypto from 'crypto';
import { db } from '../../src/prisma/db';
import { invalidateCatalogServerFree } from '../../src/lib/cache/catalogCache';

/**
 * Returns the id of an active `Category` with the given name, creating (or
 * reactivating) it as needed — e2e specs share one database across workers,
 * and `Category.name` is unique, so this is find-or-create.
 */
export async function testCategoryId(name = 'Óleo'): Promise<string> {
  const existing = await db.orm.public.Category.where({ name }).first();
  if (existing) {
    if (!existing.isActive) {
      await db.orm.public.Category.where({ id: existing.id }).update({ isActive: true, updatedAt: new Date() });
      await invalidateCatalogServerFree();
    }
    return existing.id;
  }

  try {
    const created = await db.orm.public.Category.create({
      id: crypto.randomUUID(),
      name,
      isActive: true,
      sortOrder: 0,
      updatedAt: new Date(),
    });
    await invalidateCatalogServerFree();
    return created.id;
  } catch (err) {
    // A parallel worker created the same name between our read and insert.
    const raced = await db.orm.public.Category.where({ name }).first();
    if (raced) return raced.id;
    throw err;
  }
}
