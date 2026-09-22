import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ok, err } from '@/lib/result';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import type { CategoryCreateInput, CategoryUpdateInput } from '@/features/admin/schemas/category.schema';

/**
 * Admin-managed product categories. There is no hard delete — a category is
 * retired via `isActive: false` (mirroring `PackagingOption`), and at least one
 * category must always stay active, since a product can never be created or
 * edited without one to assign it to.
 *
 * Contract: `openspec/specs/product-categories/spec.md`.
 */

/** Every category, active and inactive, in display order. */
export async function listCategories() {
  return db.orm.public.Category.orderBy([(c) => c.sortOrder.asc(), (c) => c.name.asc()]).all();
}

/** Only the categories a product may currently be assigned to, in display order. */
export async function listActiveCategories() {
  return db.orm.public.Category.where({ isActive: true })
    .orderBy([(c) => c.sortOrder.asc(), (c) => c.name.asc()])
    .all();
}

export async function createCategory(input: CategoryCreateInput) {
  const duplicate = await db.orm.public.Category.where({ name: input.name }).first();
  if (duplicate) return err(new ConflictError(`Já existe uma categoria chamada "${input.name}".`));

  const created = await db.orm.public.Category.create({
    id: crypto.randomUUID(),
    name: input.name,
    isActive: true,
    sortOrder: input.sortOrder ?? 0,
    updatedAt: new Date(),
  });
  return ok(created);
}

export async function updateCategory(id: string, input: CategoryUpdateInput) {
  const existing = await db.orm.public.Category.where({ id }).first();
  if (!existing) return err(new NotFoundError('Categoria não encontrada.'));

  if (input.name !== undefined && input.name !== existing.name) {
    const duplicate = await db.orm.public.Category.where({ name: input.name }).first();
    if (duplicate && duplicate.id !== id) {
      return err(new ConflictError(`Já existe uma categoria chamada "${input.name}".`));
    }
  }

  if (input.isActive === false && existing.isActive) {
    const active = await db.orm.public.Category.where({ isActive: true }).all();
    if (!active.some((c) => c.id !== id)) {
      return err(
        new ConflictError(
          'Não é possível desativar a única categoria ativa. Crie ou ative outra categoria primeiro.',
          'LAST_ACTIVE_CATEGORY',
        ),
      );
    }
  }

  const updated = await db.orm.public.Category.where({ id }).update({ ...input, updatedAt: new Date() });
  return ok(updated);
}

/**
 * Validates a `Product.categoryId` on create/update: it must reference an
 * existing, active category. Unknown or inactive ids are a validation failure
 * of the product payload (admin-products spec, "Unknown or inactive category").
 */
export async function assertActiveCategory(categoryId: string) {
  const category = await db.orm.public.Category.where({ id: categoryId }).first();
  if (!category || !category.isActive) return err(new ValidationError('Categoria inválida ou inativa.'));
  return ok(category);
}
