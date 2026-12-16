import { z } from 'zod';

// Contrato das respostas da SuperFrete compartilhado entre cliente real e MOCK_SUPERFRETE
const money = z.union([z.string(), z.number()]);

export const calculatorOptionSchema = z.looseObject({
  id: z.number().int(),
  name: z.string(),
  // Opções com erro podem omitir price e são filtradas antes do mapeamento
  price: money.nullish(),
  company: z.looseObject({ name: z.string().nullish() }).nullish(),
  delivery_time: z.number().nullish(),
  delivery_range: z.looseObject({ min: z.number().nullish(), max: z.number().nullish() }).nullish(),
  error: z.string().nullish(),
});

export const calculatorResponseSchema = z.array(calculatorOptionSchema);

export const cartResponseSchema = z.looseObject({
  id: z.string().min(1),
  price: money,
});

export const checkoutResponseSchema = z.looseObject({
  purchase: z
    .looseObject({
      status: z.string().nullish(),
      orders: z
        .array(z.looseObject({ id: z.string().min(1), tracking: z.string().nullish(), price: money.nullish() }))
        .optional(),
    })
    .optional(),
});

export const printTagResponseSchema = z.looseObject({
  url: z.string().min(1),
});

export const orderInfoSchema = z.looseObject({
  id: z.string().min(1),
  status: z.string().min(1),
  tracking: z.string().nullish(),
});

export const orderListResponseSchema = z.looseObject({
  data: z.array(orderInfoSchema).optional(),
});

export const userResponseSchema = z.looseObject({
  balance: money,
  limits: z.looseObject({ shipments_available: z.number().optional() }).optional(),
});

export const acknowledgementSchema = z.looseObject({});

export type CalculatorOption = z.infer<typeof calculatorOptionSchema>;
export type OrderInfo = z.infer<typeof orderInfoSchema>;
