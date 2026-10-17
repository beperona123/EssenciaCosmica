import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { productUpdateSchema } from '@/features/admin/schemas/product.schema';
import { assertActiveCategory } from '@/services/products/category.service';
import { invalidateCatalog } from '@/lib/cache/catalogCache';

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const product = await db.orm.public.Product
    .where({ id })
    .include('category')
    .include('productMedia')
    .include('batches')
    .first();

  if (!product) {
    throw new NotFoundError('Produto não encontrado.');
  }

  return NextResponse.json({ data: product }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const existing = await db.orm.public.Product.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Produto não encontrado.');
  }

  const body = await req.json();
  const parsed = productUpdateSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  }

  // Only a *change* of category must target an active one — a product may keep
  // (and be re-saved with) a category that was deactivated after assignment.
  if (parsed.data.categoryId !== undefined && parsed.data.categoryId !== existing.categoryId) {
    const category = await assertActiveCategory(parsed.data.categoryId);
    if (!category.ok) throw category.error;
  }

  const updated = await db.orm.public.Product.where({ id }).update({
    ...parsed.data,
    updatedAt: new Date(),
  });

  await invalidateCatalog(id);

  return NextResponse.json({ data: updated }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);

  const { id } = await context!.params;

  const existing = await db.orm.public.Product.where({ id }).first();
  if (!existing) {
    throw new NotFoundError('Produto não encontrado.');
  }

  await db.orm.public.Product.where({ id }).delete();

  await invalidateCatalog(id);

  return NextResponse.json({ success: true }, { status: 200 });
});
