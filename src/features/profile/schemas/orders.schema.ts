import { z } from 'zod';
import { ORDER_STATUSES, type OrderStatus } from '@/lib/constants/order-status';

// Re-export the real, persisted order lifecycle — the profile no longer keeps
// its own drifting status vocabulary. Display copy for the buyer-facing UI
// lives in ORDER_STATUS_DISPLAY_LABELS below (worded for a customer, not the
// admin operator wording `ORDER_STATUS_LABELS` uses).
export { ORDER_STATUSES };
export type { OrderStatus };

export const orderStatusEnum = z.enum(ORDER_STATUSES);

/**
 * Buyer-facing pt-BR labels. There is no "Cancelado" stage yet — order
 * cancellation isn't part of the lifecycle the system implements.
 */
export const ORDER_STATUS_DISPLAY_LABELS: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Aguardando Pagamento',
  PAYMENT_APPROVED: 'Pagamento Confirmado',
  PRODUCING: 'Confeccionando',
  SHIPPED: 'Pedido Enviado',
  DELIVERED: 'Pedido Entregue',
};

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
  subtotal: z.number(),
  shippingValue: z.number(),
  promotions: z.array(orderPromotionSchema),
  total: z.number(),
  timelineDates: z.record(z.string(), z.string()).optional(),
});

export type OrderData = z.infer<typeof orderSchema>;
