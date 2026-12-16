import crypto from 'crypto';
import { db } from '@/prisma/db';
import { ok, err } from '@/lib/result';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import type { CategoryCreateInput, CategoryUpdateInput } from '@/features/admin/schemas/category.schema';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

// Categorias não sofrem hard delete (desativadas via isActive: false) e pelo menos uma deve permanecer ativa

export async function listCategories() {
  return db.orm.public.Category.orderBy([(c) => c.sortOrder.asc(), (c) => c.name.asc()]).all();
}

export async function listActiveCategories() {
  return db.orm.public.Category.where({ isActive: true })
    .orderBy([(c) => c.sortOrder.asc(), (c) => c.name.asc()])
    .all();
}

const duplicateName = (name: string) => new ConflictError(`Já existe uma categoria chamada "${name}".`);

const lastActiveCategory = () =>
  new ConflictError(
    'Não é possível desativar a única categoria ativa. Crie ou ative outra categoria primeiro.',
    'LAST_ACTIVE_CATEGORY',
  );

// Pré-checagem amigável; em corrida na unique constraint Category_name_key, o perdedor converte para o mesmo ConflictError
async function nameTakenByOther(name: string, id?: string): Promise<boolean> {
  const row = await db.orm.public.Category.where({ name }).first();
  return !!row && row.id !== id;
}

export async function createCategory(input: CategoryCreateInput) {
  if (await nameTakenByOther(input.name)) return err(duplicateName(input.name));

  try {
    const created = await db.orm.public.Category.create({
      id: crypto.randomUUID(),
      name: input.name,
      isActive: true,
      sortOrder: input.sortOrder ?? 0,
      updatedAt: new Date(),
    });
    await invalidateCatalog();
    return ok(created);
  } catch (error) {
    if (await nameTakenByOther(input.name)) return err(duplicateName(input.name));
    throw error;
  }
}

export async function updateCategory(id: string, input: CategoryUpdateInput) {
  const existing = await db.orm.public.Category.where({ id }).first();
  if (!existing) return err(new NotFoundError('Categoria não encontrada.'));

  const isRename = input.name !== undefined && input.name !== existing.name;
  if (isRename && (await nameTakenByOther(input.name!, id))) return err(duplicateName(input.name!));

  try {
    if (input.isActive === false && existing.isActive) {
      const res = await deactivate(id, input);
      if (res.ok) await invalidateCatalog();
      return res;
    }

    const updated = await db.orm.public.Category.where({ id }).update({ ...input, updatedAt: new Date() });
    await invalidateCatalog();
    return ok(updated);
  } catch (error) {
    if (isRename && (await nameTakenByOther(input.name!, id))) return err(duplicateName(input.name!));
    throw error;
  }
}

// Trava todas as linhas ativas (FOR UPDATE) antes de contar para serializar desativações concorrentes das duas últimas categorias
async function deactivate(id: string, input: CategoryUpdateInput) {
  return db.transaction(async (tx) => {
    const plan = db.raw.sql`SELECT id FROM "Category" WHERE "isActive" = true FOR UPDATE`
      .returnsRow({ id: 'pg/text@1' })
      .build();
    const activeIds: string[] = [];
    for await (const row of tx.query(plan)) activeIds.push(row.id);

    if (!activeIds.some((activeId) => activeId !== id)) return err(lastActiveCategory());

    const updated = await tx.orm.public.Category.where({ id }).update({ ...input, updatedAt: new Date() });
    return ok(updated);
  });
}

export async function assertActiveCategory(categoryId: string) {
  const category = await db.orm.public.Category.where({ id: categoryId }).first();
  if (!category || !category.isActive) return err(new ValidationError('Categoria inválida ou inativa.'));
  return ok(category);
}
