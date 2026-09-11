import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import crypto from 'crypto';

const createPackagingSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  innerHeightMm: z.number().int().positive('Altura interna deve ser maior que 0'),
  innerWidthMm: z.number().int().positive('Largura interna deve ser maior que 0'),
  innerLengthMm: z.number().int().positive('Comprimento interno deve ser maior que 0'),
  maxWeightGrams: z.number().int().positive('Peso máximo deve ser maior que 0'),
  emptyWeightGrams: z.number().int().min(0, 'Peso da embalagem vazia não pode ser negativo').default(0),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

/** Lists every packaging option — including inactive ones, so admins can reactivate a retired box. */
export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const data = await db.orm.public.PackagingOption.orderBy((p) => p.sortOrder.asc()).all();

  return NextResponse.json({ data }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = createPackagingSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const created = await db.orm.public.PackagingOption.create({
    id: crypto.randomUUID(),
    ...parsed.data,
    updatedAt: new Date(),
  });

  return NextResponse.json({ data: created }, { status: 201 });
});
