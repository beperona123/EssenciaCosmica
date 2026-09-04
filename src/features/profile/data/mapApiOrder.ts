import { OrderData, OrderStatus } from '../schemas/orders.schema';

interface ApiOrderItem {
  productId: string;
  quantity: number;
  price: number;
  productName: string | null;
  productCategory: string | null;
}

interface ApiOrderPromotion {
  id: string;
  code: string | null;
  name: string;
  appliedAmount: number;
}

interface ApiOrderStatusHistoryEntry {
  status: string;
  createdAt: string;
}

export interface ApiOrder {
  id: string;
  status: string;
  subtotal: number | string;
  shipping: number | string;
  total: number | string;
  createdAt: string;
  orderItems: ApiOrderItem[];
  promotions: ApiOrderPromotion[];
  statusHistory?: ApiOrderStatusHistoryEntry[];
}

/**
 * `GET /api/orders` / `GET /api/orders/[id]` → the profile UI's `OrderData`.
 * No per-order address is persisted (see customer-order-lifecycle design.md);
 * `address` stays `null` until the system tracks one. Product name/category
 * come from a real (if shallow) catalog join — image enrichment is
 * `storefront-live-data`'s job.
 */
export function mapApiOrder(order: ApiOrder): OrderData {
  return {
    id: order.id,
    status: order.status as OrderStatus,
    date: order.createdAt.slice(0, 10),
    products: order.orderItems.map((item) => ({
      productId: item.productId,
      name: item.productName ?? `Produto ${item.productId.slice(0, 8)}`,
      category: item.productCategory ?? '—',
      quantity: item.quantity,
      unitPrice: Number(item.price),
    })),
    address: null,
    subtotal: Number(order.subtotal),
    shippingValue: Number(order.shipping),
    promotions: order.promotions.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      appliedAmount: Number(p.appliedAmount),
    })),
    total: Number(order.total),
    timelineDates: order.statusHistory
      ? Object.fromEntries(order.statusHistory.map((h) => [h.status, h.createdAt.slice(0, 10)]))
      : undefined,
  };
}
