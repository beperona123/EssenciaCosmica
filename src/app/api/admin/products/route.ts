import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import crypto from 'crypto';

const createProductSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  category: z.string().min(1, 'Categoria é obrigatória'),
  tarotCard: z.string().min(1, 'Tarot Card é obrigatório'),
  subtitle: z.string().optional(),
  description: z.string().min(1, 'Descrição é obrigatória'),
  ingredients: z.string().optional(),
  volume: z.string().optional(),
  fragrance: z.string().optional(),
  ritualGuidance: z.string().optional(),
});

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const q = searchParams.get('q')?.trim() ?? '';

  const offset = (page - 1) * limit;

  const allProducts = await db.orm.public.Product.orderBy((p) => p.createdAt.desc()).all();

  const filtered = q
    ? allProducts.filter(
        (p) =>
          p.name.toLowerCase().includes(q.toLowerCase()) ||
          p.category.toLowerCase().includes(q.toLowerCase())
      )
    : allProducts;

  const total = filtered.length;
  const data = filtered.slice(offset, offset + limit);

  return NextResponse.json({ data, total, page, limit }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = createProductSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
  }

  const { name, category, tarotCard, subtitle, description, ingredients, volume, fragrance, ritualGuidance } =
    parsed.data;

  const product = await db.orm.public.Product.create({
    id: crypto.randomUUID(),
    name,
    category,
    tarotCard,
    subtitle: subtitle ?? null,
    description,
    ingredients: ingredients ?? null,
    volume: volume ?? null,
    fragrance: fragrance ?? null,
    ritualGuidance: ritualGuidance ?? null,
    // price and stock are managed via Batch; set sensible DB defaults
    price: 0,
    stock: 0,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: product }, { status: 201 });
});
