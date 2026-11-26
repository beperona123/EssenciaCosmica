import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { db } from '@/prisma/db';
import { OPEN_SHIPMENT_STATUSES, ShipmentService } from '@/services/shipping/shipment.service';

/** Non-posted shipments (still moving through LABEL_PURCHASED/PRINTED) are swept if untouched this long. */
const STALE_HOURS = 6;
/** A posted-but-not-yet-delivered shipment gets a longer silence window — transit takes days, so polling every `STALE_HOURS` would be wasteful (see design "Risks — Reconcile hammering SuperFrete"). */
const POSTED_SILENT_HOURS = 24;
/** A label waiting for SuperFrete's confirmation: it comes in seconds, so silence this long means a lost webhook. */
const AWAITING_CONFIRMATION_MINUTES = 2;
const TERMINAL_SHIPMENT_STATUSES = new Set(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED']);

/**
 * Scheduled sweep for shipments whose carrier webhook may have been missed —
 * the primary safety net alongside the lazy-on-read reconcile (design D4).
 * Not wired to a scheduler yet: see the `fulfilment-cron-sweep` row in
 * `openspec/project.md` and `DEVENVIRONMENT.md` for the external wiring this
 * still needs (host cron / GitHub Actions `schedule` / uptime pinger).
 */
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const now = Date.now();
  const staleBefore = new Date(now - STALE_HOURS * 60 * 60 * 1000);
  const awaitingBefore = new Date(now - AWAITING_CONFIRMATION_MINUTES * 60 * 1000);
  const postedSilentBefore = new Date(now - POSTED_SILENT_HOURS * 60 * 60 * 1000);

  const all = await db.orm.public.Shipment.all();
  const due = all.filter((s) => {
    if (!s.superfreteOrderId || TERMINAL_SHIPMENT_STATUSES.has(s.status)) return false;
    const updatedAt = new Date(s.updatedAt);
    if (s.postedAt && !s.deliveredAt) return updatedAt < postedSilentBefore;
    return updatedAt < (OPEN_SHIPMENT_STATUSES.has(s.status) ? awaitingBefore : staleBefore);
  });

  const orderIds = [...new Set(due.map((s) => s.orderId))];
  const result = await ShipmentService.reconcileOpenShipments(orderIds);

  return NextResponse.json({ data: result }, { status: 200 });
});
