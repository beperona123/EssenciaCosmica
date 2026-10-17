import { z } from 'zod';

/**
 * The response contract of Google's OAuth token and userinfo endpoints —
 * shared by the real exchange and `MOCK_GOOGLE_AUTH` (`environment-tiers`
 * D5). Only the fields the callback reads are required.
 */
export const googleTokenResponseSchema = z.looseObject({
  access_token: z.string().min(1),
});

export const googleUserInfoSchema = z.looseObject({
  email: z.email(),
  name: z.string().optional(),
  verified_email: z.literal(true),
});
