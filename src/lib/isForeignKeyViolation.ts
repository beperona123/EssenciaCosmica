const FOREIGN_KEY_VIOLATION = '23503';

// Verifica SQLSTATE 23503 tanto no formato Prisma Next (sqlState) quanto no erro pg bruto em cause.code
export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { sqlState, constraint: failed, cause } = error as {
    sqlState?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown } | null;
  };
  const code = sqlState ?? cause?.code;
  if (code !== FOREIGN_KEY_VIOLATION) return false;
  return constraint === undefined || (failed ?? cause?.constraint) === constraint;
}
