import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import crypto from 'crypto';

const createMediaSchema = z.object({
  url: z.string().url('URL inválida'),
  mediaType: z.enum(['CATALOG_PHOTO', 'CATALOG_GIF', 'CAROUSEL_PHOTO']),
  displayOrder: z.number().int().min(1).default(1),
});

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id: productId } = await context!.params;

  const product = await db.orm.public.Product.where({ id: productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');

  const media = await db.orm.public.ProductMedia.where({ productId }).all();
  return NextResponse.json({ data: media }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id: productId } = await context!.params;

  const product = await db.orm.public.Product.where({ id: productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');

  const body = await req.json();
  const parsed = createMediaSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const media = await db.orm.public.ProductMedia.create({
    id: crypto.randomUUID(),
    productId,
    url: parsed.data.url,
    mediaType: parsed.data.mediaType,
    displayOrder: parsed.data.displayOrder,
  });

  await invalidateCatalog(productId);

  return NextResponse.json({ data: media }, { status: 201 });
});
