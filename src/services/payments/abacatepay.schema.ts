import { z } from 'zod';

// Contrato dos payloads data da AbacatePay compartilhado entre cliente real e MOCK_ABACATEPAY
export const pixChargeSchema = z.looseObject({
  id: z.string().min(1),
  status: z.string().min(1),
  brCode: z.string().min(1),
  brCodeBase64: z.string().min(1),
  expiresAt: z.string().min(1),
  devMode: z.boolean(),
});

export const chargeStatusSchema = z.looseObject({
  id: z.string().optional(),
  status: z.string().min(1),
  expiresAt: z.string().optional(),
});

export type PixCharge = z.infer<typeof pixChargeSchema>;
export type ChargeStatus = z.infer<typeof chargeStatusSchema>;
