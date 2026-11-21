import { assertProductSellable } from '@/services/products/sellability.service';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { isForeignKeyViolation } from '@/lib/isForeignKeyViolation';
import { invalidateCatalog } from '@/lib/cache/catalogCache';
import { hasConflictingSellableBatch, resolveAutoSoldOut, type BatchStatus } from '@/services/batches/batch-status.service';

const updateBatchSchema = z.object({
  totalQuantity: z.number().int().min(1).optional(),
  availableQuantity: z.number().int().min(0).optional(),
  preSalePrice: z.number().positive().nullable().optional(),
  regularPrice: z.number().positive().optional(),
  launchDate: z.string().datetime().nullable().optional(),
  status: z.enum(['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT']).optional(),
});

const BATCH_HAS_ORDERS_MESSAGE =
  'Este lote já tem pedidos e não pode ser excluído. Ele fica no histórico; marque-o como esgotado para tirá-lo da venda.';

/** Fixed forward-only lifecycle — see admin-batches spec "Status lifecycle". */
const STATUS_ORDER = ['DRAFT', 'PRE_SALE', 'ACTIVE', 'SOLD_OUT'] as const;

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const batch = await db.orm.public.Batch.where({ id }).include('product').first();
  if (!batch) throw new NotFoundError('Lote não encontrado.');

  return NextResponse.json({ data: batch }, { status: 200 });
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Batch.where({ id }).first();
  if (!existing) throw new NotFoundError('Lote não encontrado.');

  const body = await req.json();
  const parsed = updateBatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');

  if (parsed.data.status !== undefined && parsed.data.status !== existing.status) {
    const fromIndex = STATUS_ORDER.indexOf(existing.status as typeof STATUS_ORDER[number]);
    const toIndex = STATUS_ORDER.indexOf(parsed.data.status);
    if (toIndex !== fromIndex + 1) {
      throw new ValidationError(
        `Transição de status inválida: ${existing.status} → ${parsed.data.status}. O status só pode avançar um passo por vez (${STATUS_ORDER.join(' → ')}).`,
      );
    }

    if (parsed.data.status === 'ACTIVE' || parsed.data.status === 'PRE_SALE') {
      await assertProductSellable(existing.productId);
      if (await hasConflictingSellableBatch(existing.productId, id)) {
        throw new ConflictError(
          'Este produto já possui um lote ativo ou em pré-venda. Finalize ou altere o lote existente antes de avançar este.',
          'BATCH_ALREADY_SELLABLE',
        );
      }
    }
  }

  // A batch that runs out of stock while ACTIVE is no longer sellable —
  // reflect that in status automatically rather than leaving an ACTIVE batch
  // with 0 available units. Only applies when the batch is (or is becoming)
  // ACTIVE; DRAFT/PRE_SALE batches with 0 stock aren't "sold out", they just
  // haven't shipped yet.
  const effectiveStatus = (parsed.data.status ?? existing.status) as BatchStatus;
  const effectiveAvailable = parsed.data.availableQuantity ?? existing.availableQuantity;
  const resolvedStatus = resolveAutoSoldOut(effectiveStatus, effectiveAvailable);
  const finalStatus = resolvedStatus !== effectiveStatus ? resolvedStatus : parsed.data.status;

  const updated = await db.orm.public.Batch.where({ id }).update({
    ...parsed.data,
    status: finalStatus,
    // fix-order-zero-stock-marks-sold-out: a status the admin sets is theirs; the
    // system marker is cleared so a manual "Esgotado" never auto-revives.
    ...(parsed.data.status !== undefined ? { autoSoldOutAt: null } : {}),
    launchDate: parsed.data.launchDate !== undefined
      ? (parsed.data.launchDate ? new Date(parsed.data.launchDate) : null)
      : undefined,
  });

  await invalidateCatalog(existing.productId);

  return NextResponse.json({ data: updated }, { status: 200 });
});

export const DELETE = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Batch.where({ id }).first();
  if (!existing) throw new NotFoundError('Lote não encontrado.');

  const referencing = await db.orm.public.OrderItem.where({ batchId: id }).first();
  if (referencing) throw new ConflictError(BATCH_HAS_ORDERS_MESSAGE, 'BATCH_HAS_ORDERS');

  try {
    await db.orm.public.Batch.where({ id }).delete();
  } catch (error) {
    // An order committed between the check above and the delete: OrderItem.batchId is
    // ON DELETE RESTRICT, so Postgres refuses. Same business rule, same answer.
    if (isForeignKeyViolation(error, 'OrderItem_batchId_fkey')) throw new ConflictError(BATCH_HAS_ORDERS_MESSAGE, 'BATCH_HAS_ORDERS');
    throw error;
  }

  await invalidateCatalog(existing.productId);

  return NextResponse.json({ success: true }, { status: 200 });
});
