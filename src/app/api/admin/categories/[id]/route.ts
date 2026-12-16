import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { categoryUpdateSchema } from '@/features/admin/schemas/category.schema';
import { updateCategory } from '@/services/products/category.service';

// Sem handler DELETE: categorias são desativadas via PATCH { isActive: false } e a última ativa nunca pode ser desativada

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const parsed = categoryUpdateSchema.safeParse(await req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const result = await updateCategory(id, parsed.data);
  if (!result.ok) throw result.error;

  return NextResponse.json({ data: result.value }, { status: 200 });
});
