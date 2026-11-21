import { assertProductSellable } from '@/services/products/sellability.service';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { hasConflictingSellableBatch } from '@/services/batches/batch-status.service';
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
  const parsedPage = parseInt(searchParams.get('page') ?? '1', 10);
  const page = Number.isNaN(parsedPage) ? 1 : Math.max(1, parsedPage);
  const parsedLimit = parseInt(searchParams.get('limit') ?? '20', 10);
  const limit = Number.isNaN(parsedLimit) ? 20 : Math.min(100, Math.max(1, parsedLimit));
  const productId = searchParams.get('productId');
  const status = searchParams.get('status');

  let query = db.orm.public.Batch.orderBy((b) => b.createdAt.desc());
  if (productId) query = query.where((b) => b.productId.eq(productId));
  if (status) query = query.where((b) => b.status.eq(status as 'DRAFT' | 'PRE_SALE' | 'ACTIVE' | 'SOLD_OUT'));

  const { count: total } = await query.aggregate((a) => ({ count: a.count() }));
  const data = await query.limit(limit).offset((page - 1) * limit).all();

  // Attach product names
  const productIds = [...new Set(data.map((b) => b.productId))];
  const products = await Promise.all(
    productIds.map((pid) => db.orm.public.Product.where({ id: pid }).first())
  );
  const productMap = Object.fromEntries(
    products.filter(Boolean).map((p) => [p!.id, p!.name])
  );

  // One lookup for the page: which of these batches an order item references (the admin page
  // hides "Excluir" for them; the DELETE route enforces the rule regardless).
  const batchIds = data.map((b) => b.id);
  const referenced = batchIds.length
    ? await db.orm.public.OrderItem.where((oi) => oi.batchId.in(batchIds)).select('batchId').all()
    : [];
  const withOrders = new Set(referenced.map((oi) => oi.batchId));

  const enriched = data.map((b) => ({
    ...b,
    productName: productMap[b.productId] ?? '',
    hasOrders: withOrders.has(b.id),
  }));

  return NextResponse.json({ data: enriched, total, page, limit }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const body = await req.json();
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  const product = await db.orm.public.Product.where({ id: parsed.data.productId }).first();
  if (!product) throw new NotFoundError('Produto não encontrado.');

  const effectiveStatus = parsed.data.status ?? 'DRAFT';
  if (effectiveStatus === 'ACTIVE' || effectiveStatus === 'PRE_SALE') {
    await assertProductSellable(parsed.data.productId);
    if (await hasConflictingSellableBatch(parsed.data.productId)) {
      throw new ConflictError(
        'Este produto já possui um lote ativo ou em pré-venda. Finalize ou altere o lote existente antes de criar outro.',
        'BATCH_ALREADY_SELLABLE',
      );
    }
  }

  const batch = await db.orm.public.Batch.create({
    id: crypto.randomUUID(),
    ...parsed.data,
    launchDate: parsed.data.launchDate ? new Date(parsed.data.launchDate) : null,
    preSalePrice: parsed.data.preSalePrice ?? null,
    status: parsed.data.status ?? 'DRAFT',
  });

  await invalidateCatalog(parsed.data.productId);

  return NextResponse.json({ data: batch }, { status: 201 });
});
