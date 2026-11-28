import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { orderStatusSchema } from '@/lib/constants/order-status.schema';

import { OrderService } from '@/services/orders/order.service';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { isNfeStuck } from '@/services/fiscal/nfe-stuck';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { findUnlaunchedItem } from '@/services/orders/unlaunchedItem';
import { logError } from '@/lib/log';

/** Returns the admin decrypting download route for a stored fiscal object, or a legacy URL fallback when no object key exists. */
function fiscalFileUrl(
  orderId: string,
  type: 'xml' | 'danfe',
  key: string | null | undefined,
  fallback: string | null | undefined,
): string | null {
  if (key) return `/api/admin/orders/${orderId}/nfe/download?type=${type}`;
  return fallback ?? null;
}

const updateStatusSchema = z.object({
  status: orderStatusSchema,
  reason: z.string().optional(),
}).refine(
  (data) => data.status !== 'CANCELLED' || (data.status === 'CANCELLED' && typeof data.reason === 'string' && data.reason.trim().length > 0),
  { message: 'Motivo é obrigatório para cancelamento', path: ['reason'] }
).refine(
  (data) => data.status === 'CANCELLED' || typeof data.reason === 'undefined',
  { message: 'Motivo só deve ser informado em caso de cancelamento', path: ['reason'] }
);

export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  await requireAdmin(req);
  const { id } = await context!.params;

  const order = await db.orm.public.Order
    .where({ id })
    .include('orderItems', (items) => items.include('product').include('batch'))
    .include('user')
    .include('promotions')
    .include('shippingQuote')
    .include('shipments', (s) => s.include('packages'))
    .first();

  if (!order) throw new NotFoundError('Pedido não encontrado.');

  const openTasks = await db.orm.public.AdminTask.where({ orderId: id, status: 'OPEN' }).all();
  const { shipments: _shipments, ...orderWithoutShipments } = order;

  // Best-effort: resolve the order here if its PIX deadline has passed, or if
  // a carrier tracking event was missed (lazy-on-read reconcile safety net —
  // see `shipment-tracking`). Runs before the status-history read below so a
  // fresh history row is picked up in the same response. Neither ever throws.
  const reconciled = await PaymentExpiryService.reconcile(order);
  await ShipmentService.reconcileOpenShipments([id]).catch((err) => {
    logError('admin/orders/[id]', `reconcileOpenShipments failed for order ${id}`, err);
  });

  // Re-read: the shipment reconcile above may have advanced the order's
  // status/postedAt (and the shipment's own status/trackingCode)
  // independently of `reconciled` (PIX-reconcile-only).
  const freshOrder = await db.orm.public.Order.where({ id }).first();
  const shipment = (order.shipments ?? []).find((s) => s.type === 'ORIGINAL')
    ? await db.orm.public.Shipment.where({ orderId: id, type: 'ORIGINAL' }).include('packages').first()
    : null;

  // Lazy-on-read NF-e resolution: with no callback from the provider, the
  // cron sweep and this hook are the only two ways a document ever leaves
  // PENDING/PROCESSING (design.md Risks — trigger on every view, no
  // staleness threshold here, unlike the cron sweep). Never throws, but a
  // failure is logged and shown to the admin rather than swallowed.
  let fiscalDocument = await FiscalService.getActiveDocument(id);
  let reconcileError: string | null = null;
  if (fiscalDocument && (fiscalDocument.status === 'PENDING' || fiscalDocument.status === 'PROCESSING')) {
    try {
      await FiscalService.reconcile(fiscalDocument.ref);
    } catch (err) {
      logError('admin/orders/[id]', `NF-e reconcile failed for order ${id}`, err);
      reconcileError = 'Não foi possível consultar o status da NF-e agora.';
    }
    fiscalDocument = await FiscalService.getActiveDocument(id);
  }
  const fiscalDocumentView = fiscalDocument
    ? {
        status: fiscalDocument.status,
        source: (fiscalDocument.source as string | undefined) ?? 'PROVIDER',
        chave: fiscalDocument.chave ?? null,
        xmlUrl: fiscalFileUrl(id, 'xml', fiscalDocument.xmlS3Key as string | null, fiscalDocument.xmlUrl as string | null),
        danfeUrl: fiscalFileUrl(id, 'danfe', fiscalDocument.danfeS3Key as string | null, fiscalDocument.danfeUrl as string | null),
        failureMessage: (fiscalDocument.sefazMessage as string | null | undefined) ?? null,
        stuck: isNfeStuck(fiscalDocument),
        reconcileError,
      }
    : null;

  const statusHistory = await db.orm.public.OrderStatusHistory
    .where({ orderId: id })
    .all();

  const sortedHistory = [...statusHistory].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  // Immutable per-order promotion snapshot (`OrderPromotion`), oldest first.
  const promotions = [...(order.promotions ?? [])]
    .map((p) => ({
      id: p.id,
      promotionId: p.promotionId ?? null,
      code: p.code ?? null,
      name: p.name,
      discountType: p.discountType,
      value: Number(p.value),
      targetType: p.targetType,
      appliedAmount: Number(p.appliedAmount),
      createdAt: String(p.createdAt),
    }))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  // Each item names its product; the product and batch rows stay out of the response.
  // `launched` is the shared launch rule (dispatch, ready filter, e-mail), so the page can hide
  // "Despachei por fora" before the launch without re-deriving it.
  const launched = !findUnlaunchedItem(order.orderItems ?? [], new Date());
  const orderItems = (order.orderItems ?? []).map(({ product, batch: _batch, ...item }) => ({
    ...item,
    productName: product?.name ?? null,
  }));

  return NextResponse.json(
    {
      data: {
        ...orderWithoutShipments,
        ...reconciled,
        ...(freshOrder ?? {}),
        orderItems,
        launched,
        promotions,
        statusHistory: sortedHistory,
        fiscalDocument: fiscalDocumentView,
        shipment,
        openTasks,
      },
    },
    { status: 200 }
  );
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const existing = await db.orm.public.Order.where({ id }).first();
  if (!existing) throw new NotFoundError('Pedido não encontrado.');

  const body = await req.json();
  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Status inválido');

  const { status, reason } = parsed.data;
  // manual-fulfilment D5: SHIPPED only through the recorded dispatch, which
  // requires the NF-e and tells the buyer.
  if (status === 'SHIPPED') {
    throw new ValidationError('Para marcar como enviado, use "Despachei por fora": ele exige a NF-e e avisa o comprador.');
  }

  let result;
  if (status === 'CANCELLED') {
    result = await OrderService.cancelOrder(id, reason!, { actor: 'admin', actorUserId: userId });
  } else {
    result = await OrderService.advanceStatus(id, status, { actorUserId: userId });
  }

  return NextResponse.json({ data: result.order }, { status: 200 });
});
