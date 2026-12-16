import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ValidationError } from '@/lib/errors';
import { categoryCreateSchema } from '@/features/admin/schemas/category.schema';
import { createCategory, listActiveCategories, listCategories } from '@/services/products/category.service';

// Lista também inativas para permitir reativação; ?active=true restringe às categorias selecionáveis em produtos
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const onlyActive = new URL(req.url).searchParams.get('active') === 'true';
  const data = onlyActive ? await listActiveCategories() : await listCategories();

  return NextResponse.json({ data }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const parsed = categoryCreateSchema.safeParse(await req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const result = await createCategory(parsed.data);
  if (!result.ok) throw result.error;

  return NextResponse.json({ data: result.value }, { status: 201 });
});
