import { z } from 'zod';

export const orderStatusEnum = z.enum([
  'Aguardando Pagamento',
  'Pagamento Confirmado',
  'Pedido Enviado',
  'Pedido Entregue',
  'Cancelado',
]);

export type OrderStatus = z.infer<typeof orderStatusEnum>;

export const productOrderSchema = z.object({
  productId: z.string(),
  name: z.string(),
  category: z.string(),
  quantity: z.number(),
  unitPrice: z.number(),
  image: z.string().optional(),
});

export type ProductOrder = z.infer<typeof productOrderSchema>;

export const orderSchema = z.object({
  id: z.string(),
  status: orderStatusEnum,
  date: z.string(),
  products: z.array(productOrderSchema),
  address: z.any(), // will refine later
  shippingCode: z.string().optional(),
  subtotal: z.number(),
  shippingValue: z.number(),
  promotionDiscount: z.number(),
  couponDiscount: z.number(),
  total: z.number(),
  timelineDates: z.record(z.string(), z.string()).optional(),
});

export type OrderData = z.infer<typeof orderSchema>;
