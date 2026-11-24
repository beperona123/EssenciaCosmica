import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { db } from '@/prisma/db';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { logError } from '@/lib/log';
import {
  PAID_UNSHIPPED_STATUSES,
  isReadyToDispatch,
  summarizePresale,
  type PresaleSummary,
} from '@/services/orders/dispatchReadiness';
import { classifyPendingNfeState, type PendingNfeState } from '@/services/fiscal/pending-nfe';

function groupByOrder<T extends { orderId: string }>(rows: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.orderId);
    if (list) list.push(row);
    else map.set(row.orderId, [row]);
  }
  return map;
}

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const status = searchParams.get('status');
  const q = searchParams.get('q')?.trim() ?? '';
  const readyToDispatch = searchParams.get('readyToDispatch') === '1';
  const pendingNfe = searchParams.get('pendingNfe') === '1';
  const presale = searchParams.get('presale') === '1';

  const all = await db.orm.public.Order.orderBy((o) => o.createdAt.desc()).all();

  let filtered = all;
  if (status) filtered = filtered.filter((o) => o.status === status);
  if (q) {
    filtered = filtered.filter((o) =>
      o.id.toLowerCase().includes(q.toLowerCase())
    );
  }

  // "Pronto para despachar" (shipment-fulfilment "ready-to-dispatch queue") and
  // "Pré-venda" (admin-orders "Pre-sale dispatch worklist") share one rule,
  // `isReadyToDispatch`. Batch launch status is read live — no caching — so a
  // launch shows on the very next fetch. Reads are batched (one query per table
  // for the whole candidate set), never per order.
  const shipmentIdByOrderId = new Map<string, string>();
  const packagingConfirmedByOrderId = new Map<string, boolean>();
  const presaleByOrderId = new Map<string, PresaleSummary>();
  const readyByOrderId = new Map<string, boolean>();
  const nfeStateByOrderId = new Map<string, PendingNfeState | 'AUTHORIZED'>();
  if (readyToDispatch || presale) {
    const now = new Date();
    const candidates = filtered.filter((o) => PAID_UNSHIPPED_STATUSES.includes(o.status));
    const orderIds = candidates.map((o) => o.id);
    const quoteIds = candidates.map((o) => o.shippingQuoteId).filter((id): id is string => Boolean(id));
    const [shipments, quotes, fiscalDocuments, items] = candidates.length === 0
      ? [[], [], [], []]
      : await Promise.all([
          db.orm.public.Shipment.where((s) => s.orderId.in(orderIds)).all(),
          quoteIds.length === 0
            ? Promise.resolve([])
            : db.orm.public.ShippingQuote.where((q) => q.id.in(quoteIds)).all(),
          db.orm.public.FiscalDocument.where((d) => d.orderId.in(orderIds)).all(),
          db.orm.public.OrderItem.where((i) => i.orderId.in(orderIds)).include('batch').include('product').all(),
        ]);
    const shipmentByOrder = new Map(shipments.filter((s) => s.type === 'ORIGINAL').map((s) => [s.orderId, s]));
    const quoteById = new Map(quotes.map((q) => [q.id, q]));
    const docsByOrder = groupByOrder(fiscalDocuments);
    const itemsByOrder = groupByOrder(items);

    const kept = candidates.filter((o) => {
      const orderItems = itemsByOrder.get(o.id) ?? [];
      const summary = summarizePresale(orderItems, now);
      if (presale && !summary) return false;
      const shipment = shipmentByOrder.get(o.id);
      const ready = isReadyToDispatch({
        order: o,
        shipment,
        quote: o.shippingQuoteId ? quoteById.get(o.shippingQuoteId) : null,
        fiscalDocuments: docsByOrder.get(o.id) ?? [],
        items: orderItems,
        now,
      });
      if (readyToDispatch && !ready) return false;
      readyByOrderId.set(o.id, ready);
      if (summary) presaleByOrderId.set(o.id, summary);
      if (ready && shipment) {
        shipmentIdByOrderId.set(o.id, shipment.id);
        packagingConfirmedByOrderId.set(o.id, Boolean(shipment.packagingConfirmedAt));
      }
      if (presale) nfeStateByOrderId.set(o.id, classifyPendingNfeState(docsByOrder.get(o.id) ?? []) ?? 'AUTHORIZED');
      return true;
    });
    filtered = kept;
  }

  // "NF-e pendente" (`fix-presale-nfe-at-purchase`): every paid, unshipped order
  // (`PAYMENT_APPROVED` or `SEPARATING`) without an `AUTHORIZED` fiscal document,
  // pre-sale included. Read live so emitting, attaching, or cancelling updates
  // the queue on the next fetch.
  if (pendingNfe) {
    const candidates = filtered.filter((o) => o.status === 'PAYMENT_APPROVED' || o.status === 'SEPARATING');
    const checked = await Promise.all(
      candidates.map(async (o) => {
        const fiscalDocuments = await db.orm.public.FiscalDocument.where({ orderId: o.id }).all();
        const state = classifyPendingNfeState(fiscalDocuments);
        if (!state) return null;
        nfeStateByOrderId.set(o.id, state);
        return o;
      }),
    );
    filtered = checked.filter((o): o is NonNullable<typeof o> => o !== null);
  }

  const total = filtered.length;
  const pageOrders = filtered.slice((page - 1) * limit, page * limit);

  // Best-effort: resolve any expired-unpaid order on this page, and catch up
  // any shipment whose carrier webhook was missed, before serialising.
  // Neither ever throws.
  const reconciled = await PaymentExpiryService.reconcileMany(pageOrders);
  await ShipmentService.reconcileOpenShipments(pageOrders.map((o) => o.id)).catch((err) => {
    logError('admin/orders', 'reconcileOpenShipments failed', err);
  });
  const freshOrders = await Promise.all(
    pageOrders.map((o) => db.orm.public.Order.where({ id: o.id }).first()),
  );
  const data = pageOrders.map((o, i) => ({
    ...o,
    ...reconciled[i],
    ...(freshOrders[i] ?? {}),
    ...(shipmentIdByOrderId.has(o.id) ? { shipmentId: shipmentIdByOrderId.get(o.id) } : {}),
    ...(packagingConfirmedByOrderId.has(o.id) ? { packagingConfirmed: packagingConfirmedByOrderId.get(o.id) } : {}),
    ...(nfeStateByOrderId.has(o.id) ? { nfeState: nfeStateByOrderId.get(o.id) } : {}),
    ...(presaleByOrderId.has(o.id) ? { presale: presaleByOrderId.get(o.id) } : {}),
    ...(presale ? { readyToDispatch: readyByOrderId.get(o.id) === true } : {}),
  }));

  // Attach user names
  const userIds = [...new Set(data.map((o) => o.userId))];
  const users = await Promise.all(
    userIds.map((uid) => db.orm.public.User.where({ id: uid }).first())
  );
  const userMap = Object.fromEntries(
    users.filter(Boolean).map((u) => [u!.id, u!.name])
  );

  const enriched = data.map((o) => ({ ...o, customerName: userMap[o.userId] ?? 'Desconhecido' }));

  return NextResponse.json({ data: enriched, total, page, limit }, { status: 200 });
});
