import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import crypto from 'crypto';

const createBatchSchema = z.object({
  productId: z.string().uuid('productId inválido'),
  totalQuantity: z.number().int().min(1, 'Quantidade total deve ser maior que 0'),
  availableQuantity: z.number().int().min(0),
  preSalePrice: z.number().positive().nullable().optional(),
  regularPrice: z.number().positive('Preço regular é obrigatório'),
  launchDate: z.string().datetime().nullable().optional(),
  status: z.enum(['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT']).default('DRAFT'),
});

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const productId = searchParams.get('productId');
  const status = searchParams.get('status');

  const allBatches = await db.orm.public.Batch.orderBy((b) => b.createdAt.desc()).all();

  let filtered = allBatches;
  if (productId) filtered = filtered.filter((b) => b.productId === productId);
  if (status) filtered = filtered.filter((b) => b.status === status);

  const total = filtered.length;
  const data = filtered.slice((page - 1) * limit, page * limit);

  // Attach product names
  const productIds = [...new Set(data.map((b) => b.productId))];
  const products = await Promise.all(
    productIds.map((pid) => db.orm.public.Product.where({ id: pid }).first())
  );
  const productMap = Object.fromEntries(
    products.filter(Boolean).map((p) => [p!.id, p!.name])
  );

  const enriched = data.map((b) => ({ ...b, productName: productMap[b.productId] ?? '' }));

  return NextResponse.json({ data: enriched, total, page, limit }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const product = await db.orm.public.Product.where({ id: parsed.data.productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');

  const batch = await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    ...parsed.data,
    launchDate: parsed.data.launchDate ? new Date(parsed.data.launchDate) : null,
    preSalePrice: parsed.data.preSalePrice ?? null,
    status: parsed.data.status ?? 'DRAFT',
  });

  return NextResponse.json({ data: batch }, { status: 201 });
});
