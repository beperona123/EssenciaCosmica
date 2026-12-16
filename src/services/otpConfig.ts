// Módulo isolado para evitar import circular entre auth.service.ts (TTL no Redis) e email.service.ts (texto do e-mail)
export const OTP_TTL_SECONDS = 900;
