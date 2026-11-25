import crypto from 'crypto';
import { db } from '@/prisma/db';
import { InfrastructureError, NotFoundError, ValidationError } from '@/lib/errors';

export type AdminTaskType =
  | 'NFE_EMISSION_FAILED'
  | 'SHIPMENT_QUOTE_FAILED'
  | 'PACKING_NO_FIT'
  | 'WALLET_LOW_BALANCE'
  | 'LABEL_CAP_REACHED'
  | 'SHIPMENT_EXCEPTION'
  | 'SHIPMENT_RETURNED'
  | 'FREIGHT_REESTIMATE_NEEDED'
  | 'PRE_SALE_ITEM_PENDING'
  | 'PACKAGING_NOT_CONFIRMED'
  | 'STORE_CONFIG_INCOMPLETE'
  | 'BATCH_RESTOCK_BLOCKED'
  | 'PAYMENT_ON_CANCELLED_ORDER';

export type AdminTaskStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface RaiseAdminTaskInput {
  orderId?: string | null;
  shipmentId?: string | null;
  fiscalDocumentId?: string | null;
  title: string;
  detail?: string | null;
}

export interface AdminTaskListFilters {
  status?: AdminTaskStatus;
  type?: AdminTaskType;
  page?: number;
  limit?: number;
}

/**
 * Operator worklist for exceptions the shipping/fiscal flows raise instead of
 * failing silently — see `admin-tasks` capability and design D6.
 */
export class AdminTaskService {
  /**
   * Creates an open task, or — when one is already `OPEN` for the same
   * `(type, target)` — updates it in place, coalescing repeat occurrences of
   * the same condition instead of piling up duplicates. The target is the
   * most specific link given: `shipmentId` over `orderId` over
   * `fiscalDocumentId`.
   */
  static async raise(type: AdminTaskType, input: RaiseAdminTaskInput) {
    const target = input.shipmentId
      ? { shipmentId: input.shipmentId }
      : input.orderId
        ? { orderId: input.orderId }
        : input.fiscalDocumentId
          ? { fiscalDocumentId: input.fiscalDocumentId }
          : null;

    if (!target) {
      throw new ValidationError('AdminTask requer ao menos um vínculo (pedido, envio ou documento fiscal).');
    }

    // The "is one open already?" read and the write run under one transaction-scoped advisory lock keyed by
    // (type, target): two concurrent raises (a webhook and its retry, say) cannot both find none and both insert.
    return db.transaction(async (tx) => {
      await tx.execute(
        db.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`admin-task:${type}:${JSON.stringify(target)}`}))`.affectedCount().build(),
      );
      const existing = await tx.orm.public.AdminTask.where({ type, status: 'OPEN', ...target }).first();

      if (existing) {
        const updated = await tx.orm.public.AdminTask.where({ id: existing.id }).update({
          title: input.title,
          detail: input.detail ?? null,
          orderId: input.orderId ?? existing.orderId,
          shipmentId: input.shipmentId ?? existing.shipmentId,
          fiscalDocumentId: input.fiscalDocumentId ?? existing.fiscalDocumentId,
          updatedAt: new Date(),
        });
        if (!updated) throw new InfrastructureError('Falha ao atualizar tarefa administrativa.');
        return updated;
      }

      return tx.orm.public.AdminTask.create({
        id: crypto.randomUUID(),
        type,
        status: 'OPEN',
        orderId: input.orderId ?? null,
        shipmentId: input.shipmentId ?? null,
        fiscalDocumentId: input.fiscalDocumentId ?? null,
        title: input.title,
        detail: input.detail ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
  }

  private static async setStatus(id: string, status: 'RESOLVED' | 'DISMISSED', actorUserId: string) {
    const existing = await db.orm.public.AdminTask.where({ id }).first();
    if (!existing) throw new NotFoundError('Tarefa não encontrada.');

    const updated = await db.orm.public.AdminTask.where({ id }).update({
      status,
      resolvedByUserId: actorUserId,
      resolvedAt: new Date(),
      updatedAt: new Date(),
    });
    if (!updated) throw new InfrastructureError('Falha ao atualizar tarefa administrativa.');
    return updated;
  }

  static async resolve(id: string, actorUserId: string) {
    return this.setStatus(id, 'RESOLVED', actorUserId);
  }

  static async dismiss(id: string, actorUserId: string) {
    return this.setStatus(id, 'DISMISSED', actorUserId);
  }

  /** Filterable, paginated, newest-first — see `admin-tasks` spec "Admin lists and resolves tasks". */
  static async list(filters: AdminTaskListFilters) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

    const all = await db.orm.public.AdminTask.orderBy((t) => t.createdAt.desc()).all();

    let filtered = all;
    if (filters.status) filtered = filtered.filter((t) => t.status === filters.status);
    if (filters.type) filtered = filtered.filter((t) => t.type === filters.type);

    const total = filtered.length;
    const data = filtered.slice((page - 1) * limit, page * limit);

    return { data, total, page, limit };
  }
}
