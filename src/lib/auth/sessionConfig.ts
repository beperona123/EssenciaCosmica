// Fonte única dos TTLs de sessão: access token de 15 min e teto absoluto fixo de 7 dias (sem sliding) no Postgres
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_SESSION_TTL_DAYS = 7;
export const REFRESH_SESSION_TTL_SECONDS = REFRESH_SESSION_TTL_DAYS * 24 * 60 * 60;
export const REFRESH_SESSION_TTL_MS = REFRESH_SESSION_TTL_SECONDS * 1000;

export function computeSessionExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + REFRESH_SESSION_TTL_MS);
}

// Limita o Max-Age dos cookies de refresh/hint ao expiresAt absoluto da Session no Postgres
export function remainingSessionMaxAgeSeconds(
  expiresAt: Date | string,
  now: Date = new Date(),
): number {
  const targetMs = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  const diffSeconds = Math.floor((targetMs - now.getTime()) / 1000);
  return Math.max(0, diffSeconds);
}
