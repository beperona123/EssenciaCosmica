import { z } from 'zod';
import { ValidationError } from '@/lib/errors';
import type { AdminTaskStatus, AdminTaskType } from '@/services/admin/admin-task.service';

export const ADMIN_TASK_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const satisfies readonly AdminTaskStatus[];

export const ADMIN_TASK_TYPES = [
  'NFE_EMISSION_FAILED',
  'SHIPMENT_QUOTE_FAILED',
  'PACKING_NO_FIT',
  'WALLET_LOW_BALANCE',
  'LABEL_CAP_REACHED',
  'SHIPMENT_EXCEPTION',
  'SHIPMENT_RETURNED',
  'FREIGHT_REESTIMATE_NEEDED',
  'PRE_SALE_ITEM_PENDING',
  'PACKAGING_NOT_CONFIRMED',
  'STORE_CONFIG_INCOMPLETE',
  'BATCH_RESTOCK_BLOCKED',
  'PAYMENT_ON_CANCELLED_ORDER',
] as const satisfies readonly AdminTaskType[];

export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'SEPARATING',
  'PAYMENT_APPROVED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'REPLACED',
] as const;

const positiveIntParam = (defaultValue: number, max?: number) =>
  z
    .string()
    .optional()
    .transform((raw, ctx) => {
      if (raw === undefined || raw.trim() === '') return defaultValue;
      const trimmed = raw.trim();
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({ code: 'custom', message: 'Deve ser um número inteiro positivo.' });
        return z.NEVER;
      }
      const parsed = Number.parseInt(trimmed, 10);
      if (parsed < 1 || (max !== undefined && parsed > max)) {
        ctx.addIssue({
          code: 'custom',
          message: max !== undefined ? `Deve estar entre 1 e ${max}.` : 'Deve ser maior ou igual a 1.',
        });
        return z.NEVER;
      }
      return parsed;
    });

const booleanFlagParam = z
  .enum(['0', '1', 'true', 'false'])
  .optional()
  .transform((val) => val === '1' || val === 'true');

export const adminPaginationQuerySchema = z.object({
  page: positiveIntParam(1),
  limit: positiveIntParam(20, 100),
});

export const adminTasksQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(ADMIN_TASK_STATUSES).optional(),
  type: z.enum(ADMIN_TASK_TYPES).optional(),
});

export const adminUsersQuerySchema = adminPaginationQuerySchema.extend({
  q: z
    .string()
    .max(200)
    .optional()
    .transform((val) => val?.trim() ?? ''),
});

export const adminOrdersQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z
    .string()
    .max(200)
    .optional()
    .transform((val) => val?.trim() ?? ''),
  readyToDispatch: booleanFlagParam,
  pendingNfe: booleanFlagParam,
  presale: booleanFlagParam,
});

export function parseAdminListQuery<T extends z.ZodType>(
  searchParams: URLSearchParams,
  schema: T,
): z.infer<T> {
  const raw: Record<string, string | undefined> = {};
  for (const [key, value] of searchParams.entries()) {
    // Treat empty optional query params (e.g. `?status=`) as omitted so UI filter resets work cleanly.
    raw[key] = value === '' ? undefined : value;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('Parâmetros de consulta inválidos.', parsed.error.flatten().fieldErrors);
  }
  return parsed.data;
}
