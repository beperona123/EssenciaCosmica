// Limites estruturais são fixos; rate limits aceitam override por env para testes E2E com alto volume no mesmo IP

export function positiveIntFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Teto de corpo JSON no apiHandler; uploads multipart têm limite próprio
export const MAX_JSON_BODY_BYTES = 64 * 1024;

export const MAX_ORDER_LINES = 20;
export const MAX_COUPON_CODES = 5;
export const MAX_COUPON_CODE_LENGTH = 40;

export const ORDER_RATE_WINDOW_SECONDS = 15 * 60;

export const ORDER_SUBMITS_PER_WINDOW = positiveIntFromEnv('ORDER_SUBMITS_PER_15_MIN', 10);
export const ORDER_QUOTES_PER_WINDOW = positiveIntFromEnv('ORDER_QUOTES_PER_15_MIN', 60);
export const PIX_REQUESTS_PER_WINDOW = positiveIntFromEnv('PIX_REQUESTS_PER_15_MIN', 20);
