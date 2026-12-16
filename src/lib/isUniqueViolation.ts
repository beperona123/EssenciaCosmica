const UNIQUE_VIOLATION = '23505';

// Verifica SQLSTATE 23505 tanto no formato Prisma Next (sqlState) quanto no erro pg bruto em cause.code
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { sqlState, constraint: failed, cause } = error as {
    sqlState?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown } | null;
  };
  const code = sqlState ?? cause?.code;
  if (code !== UNIQUE_VIOLATION) return false;
  return constraint === undefined || (failed ?? cause?.constraint) === constraint;
}
