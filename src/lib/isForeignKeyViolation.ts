const FOREIGN_KEY_VIOLATION = '23503';

/**
 * Whether `error` is Postgres' foreign-key violation (SQLSTATE 23503), as the
 * Prisma Next driver reports it: `sqlState` and `constraint` on the error, the
 * raw pg error (with `code`) as its `cause`. Pass `constraint` to match one
 * foreign key only. Sibling of `isUniqueViolation`.
 */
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
