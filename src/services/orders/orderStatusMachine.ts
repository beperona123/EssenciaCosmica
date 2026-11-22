import { OrderStatus } from '@/lib/constants/order-status';
import { ValidationError, ConflictError } from '@/lib/errors';

export type Actor = 'admin' | 'system' | 'gateway' | 'customer';

type Edge = {
  to: OrderStatus;
  actors: Actor[];
};

const TRANSITIONS: Record<OrderStatus, Edge[]> = {
  AWAITING_PAYMENT: [
    { to: 'PAYMENT_APPROVED', actors: ['gateway'] },
    { to: 'CANCELLED', actors: ['system', 'customer'] },
  ],
  PAYMENT_APPROVED: [
    { to: 'SEPARATING', actors: ['admin'] },
    { to: 'SHIPPED', actors: ['system'] },
    { to: 'CANCELLED', actors: ['admin'] },
    { to: 'REPLACED', actors: ['admin'] },
  ],
  SEPARATING: [
    { to: 'SHIPPED', actors: ['admin', 'system'] },
    { to: 'DELIVERED', actors: ['admin', 'system'] },
    { to: 'CANCELLED', actors: ['admin'] },
    { to: 'REPLACED', actors: ['admin'] },
  ],
  SHIPPED: [
    { to: 'DELIVERED', actors: ['admin', 'system'] },
    { to: 'CANCELLED', actors: ['admin'] },
  ],
  DELIVERED: [],
  CANCELLED: [],
  REPLACED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  const edges = TRANSITIONS[from] || [];
  return edges.some((edge) => edge.to === to && edge.actors.includes(actor));
}

export function assertCanTransition(from: OrderStatus, to: OrderStatus, actor: Actor): void {
  // First, check if this target status is EVER settable by this actor.
  // We can derive all possible targets for this actor across all statuses.
  const allEdgesForActor = Object.values(TRANSITIONS).flatMap((edges) =>
    edges.filter((edge) => edge.actors.includes(actor))
  );
  const isValidTargetForActor = allEdgesForActor.some((edge) => edge.to === to);
  
  if (!isValidTargetForActor) {
    throw new ValidationError(`Status ${to} cannot be set by actor ${actor}`);
  }

  // Then, check if this specific edge is valid.
  if (!canTransition(from, to, actor)) {
    throw new ConflictError(`Cannot transition from ${from} to ${to} by actor ${actor}`);
  }
}

/**
 * Targets the admin status control may set directly. Never offered here:
 * `REPLACED` (only order recreation sets it), `SHIPPED`, and `DELIVERED`
 * straight from separation. An admin takes an order out of separation only by
 * recording its dispatch ("Despachei por fora"), so it never skips the NF-e or
 * the buyer's shipped email (manual-fulfilment D5). `SHIPPED → DELIVERED`
 * stays selectable. The admin edges themselves stay in the table.
 */
function isAdminSelectable(from: OrderStatus, to: OrderStatus): boolean {
  if (to === 'REPLACED' || to === 'SHIPPED') return false;
  return !(from === 'SEPARATING' && to === 'DELIVERED');
}

export function adminSelectableFrom(currentStatus: OrderStatus): OrderStatus[] {
  const edges = TRANSITIONS[currentStatus] || [];
  return edges
    .filter((edge) => edge.actors.includes('admin') && isAdminSelectable(currentStatus, edge.to))
    .map((edge) => edge.to);
}
