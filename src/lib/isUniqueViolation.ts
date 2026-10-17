const UNIQUE_VIOLATION = '23505';

/**
 * Whether `error` is Postgres' unique-constraint violation (SQLSTATE 23505),
 * as the Prisma Next driver reports it: `sqlState` and `constraint` on the
 * error, the raw pg error (with `code`) as its `cause`. Pass `constraint` to
 * match one index only.
 */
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
