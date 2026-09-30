import { z } from 'zod';

/**
 * The response contract of Brevo's `POST /v3/smtp/email` (`environment-tiers`
 * D5). `MOCK_OTP` never fabricates one — it skips the send and returns `null`
 * — so only real responses are parsed.
 */
export const brevoSendResultSchema = z.looseObject({
  messageId: z.string().min(1),
});

export type BrevoSendResult = z.infer<typeof brevoSendResultSchema>;
