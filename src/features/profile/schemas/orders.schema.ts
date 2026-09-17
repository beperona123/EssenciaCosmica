import { z } from 'zod';
import { ORDER_STATUSES, ORDER_STATUS_LABELS, ORDER_STATUS_SEVERITY, type OrderStatus } from '@/lib/constants/order-status';

export { ORDER_STATUSES, ORDER_STATUS_LABELS };
export type { OrderStatus };

export const orderStatusEnum = z.enum(ORDER_STATUSES);

/**
 * Semantic colour per stage.
 */
export const ORDER_STATUS_TEXT_COLOR: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'text-amber-600',
  PAYMENT_APPROVED: 'text-blue-600',
  SEPARATING: 'text-blue-600',
  SHIPPED: 'text-blue-600',
  DELIVERED: 'text-green-600',
  CANCELLED: 'text-red-600',
  REPLACED: 'text-red-600',
};

/** `OrderData.date` is `YYYY-MM-DD`; render it pt-BR (`DD/MM/YYYY`) everywhere. */
export function formatOrderDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

export const productOrderSchema = z.object({
  productId: z.string(),
  name: z.string(),
  category: z.string(),
  quantity: z.number(),
  unitPrice: z.number(),
  image: z.string().optional(),
});

export type ProductOrder = z.infer<typeof productOrderSchema>;

export const orderPromotionSchema = z.object({
  id: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  appliedAmount: z.number(),
});

export type OrderPromotionData = z.infer<typeof orderPromotionSchema>;

export const orderSchema = z.object({
  id: z.string(),
  status: orderStatusEnum,
  date: z.string(),
  products: z.array(productOrderSchema),
  // No per-order address is persisted (see customer-order-lifecycle design.md);
  // absent when the order predates a shipping-address record.
  address: z.any().nullable().optional(),
  shippingCode: z.string().optional(),
  trackingUrl: z.string().nullish(),
  subtotal: z.number(),
  shippingValue: z.number(),
  promotions: z.array(orderPromotionSchema),
  total: z.number(),
  timelineDates: z.record(z.string(), z.string()).optional(),
  cancellationReason: z.string().nullish(),
  cancelledAt: z.string().nullish(),
  replacedByOrderId: z.string().nullish(),
  recreatedFromOrderId: z.string().nullish(),
});

export type OrderData = z.infer<typeof orderSchema>;
