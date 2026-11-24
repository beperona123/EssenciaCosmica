import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { db } from '@/prisma/db';
import { PaymentExpiryService } from '@/services/payments/payment-expiry.service';
import { ShipmentService } from '@/services/shipping/shipment.service';
import { logError } from '@/lib/log';
import { findUnlaunchedItem } from '@/services/orders/unlaunchedItem';
import { classifyPendingNfeState, type PendingNfeState } from '@/services/fiscal/pending-nfe';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
  const status = searchParams.get('status');
  const q = searchParams.get('q')?.trim() ?? '';
  const readyToDispatch = searchParams.get('readyToDispatch') === '1';
  const pendingNfe = searchParams.get('pendingNfe') === '1';

  const all = await db.orm.public.Order.orderBy((o) => o.createdAt.desc()).all();

  let filtered = all;
  if (status) filtered = filtered.filter((o) => o.status === status);
  if (q) {
    filtered = filtered.filter((o) =>
      o.id.toLowerCase().includes(q.toLowerCase())
    );
  }

  // "Pronto para despachar" — see shipment-fulfilment spec's "A ready-to-dispatch
  // queue" requirement: paid/separating, a DRAFT shipment, a locked non-estimated
  // quote, no manual handling, an authorized NF-e, and every item's batch ACTIVE.
  // Batch launch status is read live here — no caching — so a launch makes the
  // order appear on the very next fetch.
  const shipmentIdByOrderId = new Map<string, string>();
  const packagingConfirmedByOrderId = new Map<string, boolean>();
  if (readyToDispatch) {
    const candidates = filtered.filter(
      (o) => ['PAYMENT_APPROVED', 'SEPARATING'].includes(o.status) && !o.manualHandlingRequired,
    );
    const checked = await Promise.all(
      candidates.map(async (o) => {
        const shipment = await db.orm.public.Shipment.where({ orderId: o.id, type: 'ORIGINAL' }).first();
        if (!shipment || shipment.status !== 'DRAFT') return null;

        const quote = o.shippingQuoteId
          ? await db.orm.public.ShippingQuote.where({ id: o.shippingQuoteId }).first()
          : null;
        if (!quote || !quote.lockedAt || quote.isEstimated) return null;

        const fiscalDocuments = await db.orm.public.FiscalDocument.where({ orderId: o.id }).all();
        if (!fiscalDocuments.some((d) => d.status === 'AUTHORIZED')) return null;

        const items = await db.orm.public.OrderItem.where({ orderId: o.id }).include('batch').all();
        if (items.length === 0 || findUnlaunchedItem(items, new Date())) return null;

        shipmentIdByOrderId.set(o.id, shipment.id);
        packagingConfirmedByOrderId.set(o.id, Boolean(shipment.packagingConfirmedAt));
        return o;
      }),
    );
    filtered = checked.filter((o): o is NonNullable<typeof o> => o !== null);
  }

  // "NF-e pendente" (`fix-presale-nfe-at-purchase`): every paid, unshipped order
  // (`PAYMENT_APPROVED` or `SEPARATING`) without an `AUTHORIZED` fiscal document,
  // pre-sale included. Read live so emitting, attaching, or cancelling updates
  // the queue on the next fetch.
  const nfeStateByOrderId = new Map<string, PendingNfeState>();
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
