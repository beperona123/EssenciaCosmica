import { db } from '@/prisma/db';
import { and, or } from '@prisma/orm-postgres/orm-client';
import type { NfeStatus } from '@/lib/constants/nfe-status';
import { normalizeCpf } from '@/lib/cpf';

export interface FiscalDocumentSearchFilters {
  orderId?: string;
  /** Matched against the order's customer name, email, or CPF — whichever the admin typed. */
  customer?: string;
  numero?: string;
  chave?: string;
  status?: NfeStatus;
  /** Applied to `authorizedAt`, falling back to `createdAt` for a document not yet authorized. */
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  limit?: number;
}

export interface FiscalDocumentSearchRow {
  id: string;
  orderId: string;
  ref: string;
  status: string;
  chave: string | null;
  numero: string | null;
  serie: string | null;
  protocolo: string | null;
  xmlS3Key: string | null;
  danfeS3Key: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
  authorizedAt: string | Date | null;
  createdAt: string | Date;
  customerName: string | null;
  customerEmail: string | null;
  [key: string]: unknown;
}

export interface FiscalDocumentSearchResult {
  data: FiscalDocumentSearchRow[];
  total: number;
  page: number;
  limit: number;
}

/** Escape LIKE/ILIKE metacharacters so a filter value matches as a literal substring. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Fiscal-document search backing `GET /api/admin/nfe` — see
 * `openspec/changes/admin-nfe/specs/admin-nfe/spec.md`. Reads only; no change
 * to emission/cancellation (`FiscalService`).
 */
export class FiscalSearchService {
  static async search(filters: FiscalDocumentSearchFilters): Promise<FiscalDocumentSearchResult> {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

    let query = db.orm.public.FiscalDocument.orderBy((f) => f.createdAt.desc());

    if (filters.orderId) {
      query = query.where((f) => f.orderId.eq(filters.orderId!));
    }
    if (filters.numero) {
      query = query.where((f) => f.numero.ilike(likePattern(filters.numero!)));
    }
    if (filters.chave) {
      query = query.where((f) => f.chave.ilike(likePattern(filters.chave!)));
    }
    if (filters.status) {
      query = query.where((f) => f.status.eq(filters.status!));
    }
    if (filters.dateFrom) {
      const from = filters.dateFrom;
      query = query.where((f) =>
        or(
          and(f.authorizedAt.isNotNull(), f.authorizedAt.gte(from)),
          and(f.authorizedAt.isNull(), f.createdAt.gte(from)),
        ),
      );
    }
    if (filters.dateTo) {
      const to = filters.dateTo;
      query = query.where((f) =>
        or(
          and(f.authorizedAt.isNotNull(), f.authorizedAt.lte(to)),
          and(f.authorizedAt.isNull(), f.createdAt.lte(to)),
        ),
      );
    }

    if (filters.customer) {
      const pattern = likePattern(filters.customer);
      const digits = normalizeCpf(filters.customer);
      const cpfPattern = digits.length > 0 ? likePattern(digits) : pattern;
      const matchingUsers = await db.orm.public.User
        .where((u) => or(u.name.ilike(pattern), u.email.ilike(pattern), u.cpf.ilike(cpfPattern)))
        .select('id')
        .all();
      const userIds = matchingUsers.map((u) => u.id);
      if (userIds.length === 0) return { data: [], total: 0, page, limit };

      const matchingOrders = await db.orm.public.Order.where((o) => o.userId.in(userIds)).select('id').all();
      const orderIds = matchingOrders.map((o) => o.id);
      if (orderIds.length === 0) return { data: [], total: 0, page, limit };

      query = query.where((f) => f.orderId.in(orderIds));
    }

    const { count: total } = await query.aggregate((a) => ({ count: a.count() }));
    const rows = await query.limit(limit).offset((page - 1) * limit).all();

    const orderIds = [...new Set(rows.map((r) => r.orderId))];
    const orders = orderIds.length
      ? await db.orm.public.Order.where((o) => o.id.in(orderIds)).select('id', 'userId').all()
      : [];
    const userIdByOrderId = new Map(orders.map((o) => [o.id, o.userId]));
    const relatedUserIds = [...new Set(orders.map((o) => o.userId))];
    const users = relatedUserIds.length
      ? await db.orm.public.User.where((u) => u.id.in(relatedUserIds)).select('id', 'name', 'email').all()
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));

    const data: FiscalDocumentSearchRow[] = rows.map((row) => {
      const userId = userIdByOrderId.get(row.orderId);
      const user = userId ? userById.get(userId) : undefined;
      return {
        ...row,
        customerName: user?.name ?? null,
        customerEmail: user?.email ?? null,
      };
    });

    return { data, total, page, limit };
  }
}
