import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { db } from '@/prisma/db';
import { OPEN_SHIPMENT_STATUSES, ShipmentService } from '@/services/shipping/shipment.service';

// Limite de silêncio para envios ainda em LABEL_PURCHASED/PRINTED antes da reconciliação
const STALE_HOURS = 6;
// Janela maior para envios já postados porque o trânsito leva dias e evita excesso de consultas na SuperFrete
const POSTED_SILENT_HOURS = 24;
// Confirmação da etiqueta chega em segundos; silêncio acima disto indica webhook perdido
const AWAITING_CONFIRMATION_MINUTES = 2;
const TERMINAL_SHIPMENT_STATUSES = new Set(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED']);

// Varredura agendada complementar à reconciliação preguiçosa em leitura para webhooks de envio perdidos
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
