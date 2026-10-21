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
  name: string;
  code: string | null;
  discountType?: string;
  value?: number;
  appliedAmount: number;
}

interface ApiOrderStatusHistoryEntry {
  status: string;
  createdAt: string;
}

interface ApiShippingAddress {
  cep: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
}

export interface ApiOrder {
  id: string;
  status: string;
  createdAt: string;
  subtotal: number | string;
  shipping: number | string;
  discount?: number | string;
  total: number | string;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  paymentExpiresAt?: string | null;
  replacedByOrderId?: string | null;
  recreatedFromOrderId?: string | null;
  trackingCode?: string | null;
  trackingUrl?: string | null;
  danfeUrl?: string | null;
  orderItems: ApiOrderItem[];
  promotions: ApiOrderPromotion[];
  statusHistory?: ApiOrderStatusHistoryEntry[];
  shippingAddress?: ApiShippingAddress | null;
}

/**
 * `GET /api/orders` / `GET /api/orders/[id]` → the profile UI's `OrderData`.
 * `address` comes from the order's `OrderShippingAddress` snapshot
 * (`checkout-shipping-quote`) — `null` only for an order placed before that
 * change shipped. Product name/category come from a real (if shallow)
 * catalog join — image enrichment is `storefront-live-data`'s job.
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
    address: order.shippingAddress
      ? {
          street: order.shippingAddress.street,
          number: order.shippingAddress.number,
          complement: order.shippingAddress.complement,
          neighborhood: order.shippingAddress.district,
          city: order.shippingAddress.city,
          state: order.shippingAddress.state,
          zipCode: order.shippingAddress.cep,
        }
      : null,
    subtotal: Number(order.subtotal),
    shippingValue: Number(order.shipping),
    shippingCode: order.trackingCode ?? undefined,
    trackingUrl: order.trackingUrl ?? undefined,
    danfeUrl: order.danfeUrl ?? null,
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
    replacedByOrderId: order.replacedByOrderId ?? null,
    cancellationReason: order.cancellationReason ?? null,
    recreatedFromOrderId: order.recreatedFromOrderId ?? null,
  };
}
