import { z } from 'zod';

// Contrato da resposta de POST /v3/smtp/email da Brevo (MOCK_OTP retorna null sem passar por este parser)
export const brevoSendResultSchema = z.looseObject({
  messageId: z.string().min(1),
});

export type BrevoSendResult = z.infer<typeof brevoSendResultSchema>;
