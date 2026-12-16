import { z } from 'zod';
import { ADMIN_SETTABLE_ORDER_STATUSES, ORDER_STATUSES } from './order-status';

// Separado de order-status.ts para bundles client que só usam as constantes não carregarem Zod
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const adminSettableOrderStatusSchema = z.enum(ADMIN_SETTABLE_ORDER_STATUSES);
