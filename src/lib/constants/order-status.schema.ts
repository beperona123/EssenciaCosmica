import { z } from 'zod';
import { ADMIN_SETTABLE_ORDER_STATUSES, ORDER_STATUSES } from './order-status';

// Kept apart from order-status.ts so client bundles that only need the constants (the cart
// store, on every customer page) do not ship zod.
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const adminSettableOrderStatusSchema = z.enum(ADMIN_SETTABLE_ORDER_STATUSES);
