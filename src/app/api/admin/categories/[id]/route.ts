import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { categoryUpdateSchema } from '@/features/admin/schemas/category.schema';
import { updateCategory } from '@/services/products/category.service';

// No DELETE handler: a `Category` is retired via `PATCH { isActive: false }`
// (product-categories spec, "No hard delete"), and the last active category
// can never be deactivated.

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const parsed = categoryUpdateSchema.safeParse(await req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const result = await updateCategory(id, parsed.data);
  if (!result.ok) throw result.error;

  return NextResponse.json({ data: result.value }, { status: 200 });
});
