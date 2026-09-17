import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { AuthenticationError, InfrastructureError } from '@/lib/errors';
import { db } from '@/prisma/db';
import { ShipmentService } from '@/services/shipping/shipment.service';

/** Non-posted shipments (still moving through LABEL_PURCHASED/PRINTED) are swept if untouched this long. */
const STALE_HOURS = 6;
/** A posted-but-not-yet-delivered shipment gets a longer silence window — transit takes days, so polling every `STALE_HOURS` would be wasteful (see design "Risks — Reconcile hammering SuperFrete"). */
const POSTED_SILENT_HOURS = 24;
const TERMINAL_SHIPMENT_STATUSES = new Set(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED']);

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get('authorization');
  if (header?.startsWith('Bearer ')) {
    return timingSafeEqualStrings(header.slice('Bearer '.length), secret);
  }
  const query = req.nextUrl.searchParams.get('secret');
  if (query) return timingSafeEqualStrings(query, secret);
  return false;
}

/**
 * Scheduled sweep for shipments whose carrier webhook may have been missed —
 * the primary safety net alongside the lazy-on-read reconcile (design D4).
 * Not wired to a scheduler yet: see the `fulfilment-cron-sweep` row in
 * `openspec/project.md` and `DEVENVIRONMENT.md` for the external wiring this
 * still needs (host cron / GitHub Actions `schedule` / uptime pinger).
 */
export const GET = apiHandler(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new InfrastructureError('CRON_SECRET não configurado.');
  if (!isAuthorized(req, secret)) throw new AuthenticationError('Credencial de cron ausente ou inválida.');

  const now = Date.now();
  const staleBefore = new Date(now - STALE_HOURS * 60 * 60 * 1000);
  const postedSilentBefore = new Date(now - POSTED_SILENT_HOURS * 60 * 60 * 1000);

  const all = await db.orm.public.Shipment.all();
  const due = all.filter((s) => {
    if (!s.superfreteOrderId || TERMINAL_SHIPMENT_STATUSES.has(s.status)) return false;
    const updatedAt = new Date(s.updatedAt);
    if (s.postedAt && !s.deliveredAt) return updatedAt < postedSilentBefore;
    return updatedAt < staleBefore;
  });

  const orderIds = [...new Set(due.map((s) => s.orderId))];
  const result = await ShipmentService.reconcileOpenShipments(orderIds);

  return NextResponse.json({ data: result }, { status: 200 });
});
