import { z } from 'zod';

/**
 * The response contract AbacatePay's `data` payloads must satisfy — shared by
 * the real client and `MOCK_ABACATEPAY` (`environment-tiers` D5), so a mock
 * cannot drift from what the real API returns. Only the fields this codebase
 * reads are required; anything else AbacatePay adds passes through untouched.
 */
export const pixChargeSchema = z.looseObject({
  id: z.string().min(1),
  status: z.string().min(1),
  brCode: z.string().min(1),
  brCodeBase64: z.string().min(1),
  expiresAt: z.string().min(1),
  devMode: z.boolean(),
});

/** Only `status` is read (payment expiry / confirmation); `id`/`expiresAt` pass through when present. */
export const chargeStatusSchema = z.looseObject({
  id: z.string().optional(),
  status: z.string().min(1),
  expiresAt: z.string().optional(),
});

export type PixCharge = z.infer<typeof pixChargeSchema>;
export type ChargeStatus = z.infer<typeof chargeStatusSchema>;
