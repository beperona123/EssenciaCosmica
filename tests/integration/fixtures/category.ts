import crypto from 'crypto';
import { db } from '@/prisma/db';

/**
 * Returns the id of an active `Category` with the given name, creating it (or
 * reactivating it) as needed. `Category` rows are never truncated between
 * integration tests — truncating with CASCADE would also wipe `Product` — so
 * this is find-or-create rather than a fresh insert.
 */
export async function testCategoryId(name = 'Óleo'): Promise<string> {
  const existing = await db.orm.public.Category.where({ name }).first();
  if (existing) {
    if (!existing.isActive) {
      await db.orm.public.Category.where({ id: existing.id }).update({ isActive: true, updatedAt: new Date() });
    }
    return existing.id;
  }

  const created = await db.orm.public.Category.create({
    id: crypto.randomUUID(),
    name,
    isActive: true,
    sortOrder: 0,
    updatedAt: new Date(),
  });
  return created.id;
}

/** Deactivates every currently-active category, bypassing the service invariant (test setup only). */
export async function deactivateAllCategories(): Promise<void> {
  const active = await db.orm.public.Category.where({ isActive: true }).all();
  for (const category of active) {
    await db.orm.public.Category.where({ id: category.id }).update({ isActive: false, updatedAt: new Date() });
  }
}
