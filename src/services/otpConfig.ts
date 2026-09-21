/**
 * How long a generated OTP code remains valid, in seconds — the single source of
 * truth for both the Redis TTL (auth.service.ts, all 3 OTP flows) and the
 * "expires in N minutes" copy shown in the OTP email (email.service.ts). Lives in
 * its own module, not inside either of those, since auth.service.ts already imports
 * from email.service.ts — putting it in either would risk a circular import.
 */
export const OTP_TTL_SECONDS = 900;
