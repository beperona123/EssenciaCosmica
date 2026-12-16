import { z } from 'zod';

// Contrato compartilhado entre o OAuth real do Google e MOCK_GOOGLE_AUTH apenas com os campos lidos no callback
export const googleTokenResponseSchema = z.looseObject({
  access_token: z.string().min(1),
});

export const googleUserInfoSchema = z.looseObject({
  email: z.email(),
  name: z.string().optional(),
  verified_email: z.literal(true),
});
